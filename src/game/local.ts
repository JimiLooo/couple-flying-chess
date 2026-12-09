import { PLAYABLE_THEMES } from '../data/defaultThemes.ts';
import { isRetiredClassic, wasBundledClassicCard, wasBundledPreviewCard } from '../data/retiredCards.ts';
import type { ReferenceTheme, Task, Theme } from '../types/index.ts';
import { createGame, type Game } from './engine.ts';
import {
  AVATARS,
  COLORS,
  isRecord,
  validAvatar,
  validGender,
  validateDeck,
  type PlayerIdentity,
  type TaskDeck,
} from './profile.ts';
import { DEFAULT_RULES, isLevel, readRules, type TableRules } from './rules.ts';
import { mergeTasks, readTask } from './tasks.ts';
import { restoreGame, type SaveVersion } from './restore.ts';
import { DEFAULT_SEAT_NAMES, SEAT_GENDERS } from './trio.ts';

export const LEGACY_KEY = 'couples-ludo-game-state';
export const LOCAL_KEY = 'couples-ludo:v7';
export interface Draft extends PlayerIdentity {
  id: string;
}
export interface Match {
  game: Game;
  deck: TaskDeck;
}
export interface SavedCard {
  sourceKind: string;
  task: Task;
}
export interface LocalData {
  themes: Theme[];
  referenceEdits: ReferenceTheme[];
  themeId: string;
  drafts: Draft[];
  rules: TableRules;
  match: Match | null;
}
export function newMatch(
  drafts: Draft[],
  theme: Theme,
  rules = DEFAULT_RULES
): Match {
  const deck = validateDeck(theme);
  const game = createGame(
    drafts.map((draft, i) => ({
      id: draft.id,
      color: COLORS[i],
      profile: draft,
    })),
    deck,
    Math.random,
    rules
  );
  return { game, deck };
}
// An explicitly edited combined deck is used as saved. Otherwise compose the current library at start.
export function defaultMatchTheme(themes: Theme[]): Theme {
  const builtIn = PLAYABLE_THEMES[0];
  const mixed = themes.find((theme) => theme.id === builtIn.id) ?? builtIn;
  if (mixed.tasks !== builtIn.tasks && JSON.stringify(mixed.tasks) !== JSON.stringify(builtIn.tasks)) return mixed;
  const packs = themes.filter((theme) => theme.id !== builtIn.id);
  if (mixed === builtIn && packs.length === PLAYABLE_THEMES.length - 1 && packs.every((theme, i) => theme === PLAYABLE_THEMES[i + 1])) return builtIn;
  return { ...mixed, tasks: mergeTasks([], packs.flatMap((theme) => theme.tasks)) };
}
export function newDefaultMatch({ drafts, themes }: Pick<LocalData, 'drafts' | 'themes'>): Match {
  return newMatch(drafts, defaultMatchTheme(themes));
}
function read(storage: Pick<Storage, 'getItem'>, key: string) {
  try {
    const value: unknown = JSON.parse(storage.getItem(key) || 'null');
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}
function records(raw: unknown) {
  return Array.isArray(raw) ? raw.filter(isRecord) : [];
}
function migrateTask(raw: unknown, id: string): Task | null {
  if (typeof raw !== 'string') return readTask(raw);
  const known = PLAYABLE_THEMES.find((t) => t.id === id)?.tasks.find((t) => t.text === raw);
  return known ?? readTask({ text: raw, participants: 3, kind: 'interaction', level: 5 });
}
function savedCards(raw: unknown[], id: string, version: SaveVersion) {
  const stripPreviews = version === 4 && id.startsWith('trio-');
  return raw.flatMap<SavedCard | null>((entry) => {
    const task = migrateTask(entry, id);
    if (!task) return [null];
    // Preview fingerprints and old draw bags were keyed by the kind on disk.
    const sourceKind = isRecord(entry) && typeof entry.kind === 'string' ? entry.kind : task.kind;
    if (stripPreviews && wasBundledPreviewCard(task, sourceKind)) return [];
    return [{ sourceKind, task }];
  });
}
function library(raw: unknown, savedReferences: unknown, version: SaveVersion, olderLibrary: boolean) {
  const active = new Map(PLAYABLE_THEMES.map((t) => [t.id, t]));
  const archive = new Map<string, ReferenceTheme>();
  function restore(t: Record<string, unknown>, reference: boolean) {
    if (typeof t.id !== 'string' || typeof t.name !== 'string' || !Array.isArray(t.tasks)) return;
    const id = t.id;
    const meta: Omit<Theme, 'tasks'> = {
      id,
      name: t.name,
      desc: typeof t.desc === 'string' ? t.desc : '',
      audience: t.audience === 'male' || t.audience === 'female' ? t.audience : 'common',
    };
    if (isLevel(t.level)) meta.level = t.level;
    if (isRetiredClassic(id) || reference) {
      const texts = t.tasks.map((c) => typeof c === 'string' ? c : c?.text ?? c?.trio)
        .filter((v): v is string => typeof v === 'string' && !wasBundledClassicCard(id, v));
      if (texts.length) archive.set(id, { ...meta, tasks: texts });
      return;
    }
    const cards = savedCards(t.tasks, id, version).map((entry) => entry?.task ?? null);
    // Keep personal edits to an older edition, without shadowing its replacement in new games.
    const revised = PLAYABLE_THEMES.find((theme) => theme.id === id && id.startsWith('trio-'));
    const oldEdition = olderLibrary && revised && !cards.some((c) => c?.main) &&
      (version < 5 || t.name.includes('三人分工') || cards.some((c) => c?.participants === 3 && /\{(?:男生|女生[12])\}/.test(c.text)));
    const activeId = oldEdition ? 'saved-' + id : id;
    if (cards.every((card) => card !== null)) {
      active.set(activeId, { ...meta, id: activeId, tasks: mergeTasks([], cards) });
    } else {
      const texts = t.tasks.map((card) => typeof card === 'string' ? card : card?.text ?? card?.trio)
        .filter((text): text is string => typeof text === 'string');
      archive.set(id, { ...meta, tasks: texts });
    }
  }
  for (const t of records(savedReferences)) restore(t, true);
  for (const t of records(raw)) restore(t, false);
  return { themes: [...active.values()], referenceEdits: [...archive.values()] };
}
function restoreDrafts(saved: Record<string, unknown>[]): Draft[] {
  const ids = new Set<string>();
  return SEAT_GENDERS.map((gender, index) => {
    const old = saved[index];
    let number = index + 1;
    let id = typeof old?.id === 'string' && old.id ? old.id : `seat-${number}`;
    while (ids.has(id)) id = `seat-${++number}`;
    ids.add(id);
    return {
      id,
      name: typeof old?.name === 'string' ? old.name : DEFAULT_SEAT_NAMES[index],
      avatar: validAvatar(old?.avatar) ? old.avatar : AVATARS[index],
      gender: validGender(old?.gender) ? old.gender : gender,
    };
  });
}
function restoreMatch(raw: unknown, drafts: Draft[], themes: Theme[], version: SaveVersion): Match | null {
  if (!isRecord(raw) || !isRecord(raw.game)) return null;
  try {
    let source = raw.deck;
    if (!source && version === 3 && isRecord(raw.decks)) {
      const decks = raw.decks;
      const players = records(raw.game.players);
      const first = players[0];
      if (!first) return null;
      const taskSnapshot = decks[String(first.id)];
      if (!Array.isArray(taskSnapshot) || !players.every((p) => p.deckName === first.deckName &&
        JSON.stringify(decks[String(p.id)]) === JSON.stringify(taskSnapshot))) return null;
      const candidates = themes.filter((t) => t.name === first.deckName);
      const theme = candidates.length === 1 ? candidates[0] : candidates.find((t) =>
        JSON.stringify(t.tasks.map(readTask)) === JSON.stringify(taskSnapshot.map((card) => migrateTask(card, t.id))));
      if (!theme) return null;
      source = { ...theme, tasks: taskSnapshot };
    }
    if (!isRecord(source) || typeof source.id !== 'string' || !Array.isArray(source.tasks))
      return null;
    const id = source.id;
    const cards = savedCards(source.tasks, id, version);
    if (!cards.every((entry) => entry !== null)) return null;
    const deck = validateDeck({ ...source, id, tasks: cards.map((entry) => entry.task) });
    const deckChanged = version === 4 &&
      JSON.stringify(source.tasks.map(readTask)) !== JSON.stringify(deck.tasks);
    const game = restoreGame(raw.game, drafts, deck, version, cards, deckChanged);
    return game ? { game, deck } : null;
  } catch {
    return null;
  }
}
export function loadLocal(storage: Pick<Storage, 'getItem'>): LocalData {
  const latest = read(storage, LOCAL_KEY);
  const v6 = latest ? null : read(storage, 'couples-ludo:v6');
  const previous = latest || v6 ? null : read(storage, 'couples-ludo:v5');
  const preview = latest || v6 || previous ? null : read(storage, 'couples-ludo:v4');
  const version = latest ? 7 : v6 ? 6 : previous ? 5 : preview ? 4 : 3;
  const current = latest ?? v6 ?? previous ?? preview ?? read(storage, 'couples-ludo:v3') ?? read(storage, 'couples-ludo:v2');
  const legacy = current ? null : read(storage, LEGACY_KEY);
  const catalog = library(current?.themes ?? legacy?.themes, current?.referenceEdits, version, current?.libraryEdition !== 2);
  const saved = current
    ? records(current.drafts)
    : records(legacy?.players)
        .sort((a, b) => Number(a.id) - Number(b.id))
        .map((p) => ({ ...p, gender: p.role }));
  const drafts = restoreDrafts(saved);
  const selected = current?.themeId ?? (saved[0] as Record<string, unknown> | undefined)?.themeId;
  const themeId =
    catalog.themes.find((t) => typeof selected === 'string' && t.id === selected && t.tasks.length)?.id ??
    catalog.themes.find((t) => t.tasks.length)?.id ??
    PLAYABLE_THEMES[0].id;
  return {
    ...catalog,
    drafts,
    themeId,
    rules: readRules(current?.rules) ?? DEFAULT_RULES,
    match: restoreMatch(current?.match, drafts, catalog.themes, version),
  };
}
export function saveLocal(storage: Pick<Storage, 'setItem'>, data: LocalData) {
  const themes = data.themes.filter((t) => {
    const original = PLAYABLE_THEMES.find((d) => d.id === t.id);
    if (!original) return true;
    return (
      t.name !== original.name ||
      t.desc !== original.desc ||
      t.level !== original.level ||
      t.audience !== original.audience ||
      t.tasks.length !== original.tasks.length ||
      t.tasks.some((card, i) => {
        const base = original.tasks[i];
        return (
          card.text !== base.text ||
          card.main !== base.main ||
          card.target !== base.target ||
          card.kind !== base.kind ||
          card.level !== base.level ||
          card.participants !== base.participants
        );
      })
    );
  });
  storage.setItem(LOCAL_KEY, JSON.stringify({ ...data, themes, libraryEdition: 2 }));
}
