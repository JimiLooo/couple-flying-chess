import { validPattern } from './boardPattern.ts';
import type { ThemeLevel } from '../types/index.ts';
import { drawPool } from './draw.ts';
import { createGame, dealLanding, movementPath, withParticipants, type Game, type Piece } from './engine.ts';
import type { Draft, SavedCard } from './local.ts';
import { isRecord, validateIdentity, type TaskDeck } from './profile.ts';
import { type BoardTile, DEFAULT_RULES, isLevel, layoutOf, legacyDrinkPositions, planBoard, readRules, validSpecialPositions, validRingLevels } from './rules.ts';
import { normalizeTaskKind, readTask, resolveTask } from './tasks.ts';
import { authoredPartners } from './originalTrio.ts';
import { canLead, SEAT_COUNT } from './trio.ts';

export type SaveVersion = 3 | 4 | 5 | 6 | 7;

function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}
function restoreDrawnTexts(
  raw: Record<string, unknown>, deck: TaskDeck, version: SaveVersion, cards: SavedCard[], deckChanged: boolean
): string[] | null {
  if (version === 7) {
    const used = raw.drawnTexts;
    const known = new Set(deck.tasks.map((t) => t.text));
    return Array.isArray(used) && new Set(used).size === used.length && used.every((v) => known.has(v)) ? [...used] : null;
  }
  if (!isRecord(raw.bags)) return null;
  const used = new Set<string>();
  for (const [key, bag] of Object.entries(raw.bags)) {
    if ((version === 4 && key.startsWith('table/')) || (version === 6 && key.startsWith('board/'))) continue;
    const [source, rawKind, levelId, gender] = key.split('/');
    const level = Number(levelId);
    if (source !== 'deck' || !isLevel(level) || !normalizeTaskKind(rawKind) || !isRecord(bag)) return null;
    if (gender !== undefined && gender !== 'male' && gender !== 'female') return null;
    if (key !== ['deck', rawKind, String(level), ...(gender ? [gender] : [])].join('/')) return null;
    const group = cards.filter((c) => c.sourceKind === rawKind && c.task.level === level).map((c) => c.task);
    const pool = group.filter((t) => gender === undefined || canLead(t.main, gender));
    // Removing v4 preview cards invalidates saved indices, but the group key still identifies all surviving cards.
    if (!deckChanged) {
      if (group.some((t) => t.main) !== (gender !== undefined)) return null;
      const { last, remaining } = bag;
      if (!inRange(last, 0, pool.length - 1) || !Array.isArray(remaining) || new Set(remaining).size !== remaining.length ||
          !remaining.every((i) => inRange(i, 0, pool.length - 1) && i !== last)) return null;
    }
    // Previous versions refilled exhausted bags. Even cards now in 'remaining' may have appeared in an earlier cycle.
    for (const t of pool) used.add(t.text);
  }
  return [...used];
}
function restoreMove(raw: unknown, players: Piece[]): Game['lastMove'] {
  if (raw === null) return null;
  if (
    isRecord(raw) &&
    raw.start === true &&
    typeof raw.playerId === 'string' &&
    players.some((p) => p.id === raw.playerId) &&
    inRange(raw.turnNumber, 1, Number.MAX_SAFE_INTEGER) &&
    inRange(raw.from, 0, 0) &&
    inRange(raw.roll, 0, 6) &&
    Array.isArray(raw.path) &&
    // Older saves entered at step 1; takeoff now stays on the start square.
    JSON.stringify(raw.path) === (raw.roll === 0 && raw.path[0] === 1 ? '[1]' : '[]')
  ) {
    return {
      playerId: raw.playerId,
      turnNumber: raw.turnNumber,
      from: 0,
      roll: raw.roll,
      path: raw.roll === 0 && raw.path[0] === 1 ? [1] : [],
      start: true,
    };
  }
  if (
    isRecord(raw) &&
    raw.start === undefined &&
    typeof raw.playerId === 'string' &&
    players.some((p) => p.id === raw.playerId) &&
    inRange(raw.turnNumber, 1, Number.MAX_SAFE_INTEGER) &&
    inRange(raw.from, 0, 47) &&
    inRange(raw.roll, 1, 6)
  ) {
    const path = movementPath(raw.from, raw.roll);
    if (JSON.stringify(path) === JSON.stringify(raw.path))
      return {
        playerId: raw.playerId,
        turnNumber: raw.turnNumber,
        from: raw.from,
        roll: raw.roll,
        path,
      };
  }
  throw new Error('无效的行动记录');
}
export function restoreGame(
  raw: Record<string, unknown>,
  drafts: Draft[],
  deck: TaskDeck,
  version: SaveVersion,
  cards: SavedCard[],
  deckChanged: boolean
): Game | null {
  if (
    !Array.isArray(raw.players) ||
    raw.players.length !== SEAT_COUNT ||
    !Array.isArray(raw.board) ||
    raw.board.length !== 49
  )
    return null;
  const players: Piece[] = [];
  for (const p of raw.players) {
    if (
      !isRecord(p) ||
      typeof p.id !== 'string' ||
      typeof p.color !== 'string' ||
      !inRange(p.step, 0, 48) ||
      (p.airborne !== undefined && p.airborne !== true) ||
      (p.airborne === true && p.step !== 0) ||
      (p.startMisses !== undefined && !inRange(p.startMisses, 0, 3)) ||
      (p.startReady !== undefined && p.startReady !== true)
    )
      return null;
    const gender =
      version === 3 && p.gender === undefined ? drafts.find((d) => d.id === p.id)?.gender : p.gender;
    players.push({
      ...validateIdentity({ ...p, gender }),
      id: p.id,
      color: p.color,
      step: p.step,
      ...(p.airborne ? { airborne: true } : {}),
      ...(p.startMisses ? { startMisses: p.startMisses } : {}),
      ...(p.startReady ? { startReady: true } : {}),
    });
  }
  const actor = players.find((p) => p.id === raw.turnId);
  if (!actor || !inRange(raw.turnNumber, 1, Number.MAX_SAFE_INTEGER)) return null;
  const settings = version === 3 ? DEFAULT_RULES : readRules(raw.rules);
  if (!settings) return null;
  const game = createGame(
    players.map((p) => ({ ...p, profile: p })),
    deck,
    version >= 6 ? () => 0 : Math.random,
    settings
  );
  const reclassified = cards.some(({ task, sourceKind }) => task.kind !== sourceKind);
  const fixedBoard = version === 7 && raw.fixedBoard === true;
  let savedBoard: BoardTile[] | undefined;
  let layout = layoutOf(game.board);
  if (version >= 6) {
    if (!isRecord(raw.board[0]) || raw.board[0].kind !== 'start') return null;
    const tiles: BoardTile[] = [{ kind: 'start' }];
    const levels: ThemeLevel[] = [];
    const drinks: number[] = [];
    const blanks: number[] = [];
    for (let step = 1; step < raw.board.length; step++) {
      const tile = raw.board[step];
      if (!isRecord(tile) || !isLevel(tile.level)) return null;
      const kind = tile.kind === 'blank' ? 'blank' : normalizeTaskKind(tile.kind);
      if (!kind) return null;
      tiles.push({ kind, level: tile.level });
      levels.push(tile.level);
      if (tile.kind === 'drink') drinks.push(step);
      if (tile.kind === 'blank') blanks.push(step);
    }
    if (!validRingLevels(levels, settings.maxLevel)) return null;
    layout = { levels, drinks, blanks };
    // A merged category changes the rotation of task kinds, but not the ring levels or drinks.
    if (fixedBoard) {
      if ((settings.drink && drinks.length !== 7) || !validSpecialPositions(layout, settings.drink) ||
          !validPattern(tiles, settings.drink && settings.maxLevel === 5)) return null;
      savedBoard = tiles;
    } else if (!reclassified) {
      const expected = planBoard(deck.tasks, game.rules, actor.gender, layout);
      if (JSON.stringify(raw.board) !== JSON.stringify(expected)) return null;
    }
    if (!validSpecialPositions(layout, settings.drink)) {
      // Reduce the early alternating board once, preserving the current card and its outcome.
      if (!settings.drink || blanks.length || drinks.length !== 23 || !drinks.every((step, i) => step === (i + 1) * 2)) return null;
      layout.drinks = legacyDrinkPositions(Math.random, drinks, actor.step);
    }
  } else {
    // These saves predate persisted spiral layouts and could have a pending task at any landing.
    layout = { levels: layout.levels, drinks: settings.drink ? legacyDrinkPositions(Math.random) : [], blanks: [] };
  }
  if (!fixedBoard) delete game.fixedBoard;
  Object.assign(game, {
    players,
    turnId: actor.id,
    turnNumber: raw.turnNumber,
    board: savedBoard ?? planBoard(deck.tasks, game.rules, actor.gender, layout),
    drawnTexts: [],
    candidates: [],
    selection: null,
    pending: null,
    lastMove: restoreMove(raw.lastMove, players),
  });
  const outcome = raw.lastForfeit;
  if (outcome !== undefined && outcome !== null) {
    if (!isRecord(outcome) || typeof outcome.playerId !== 'string' ||
        !players.some((p) => p.id === outcome.playerId && p.step === outcome.step) ||
        !inRange(outcome.step, 0, 48) || (outcome.penalty !== 'drink' && outcome.penalty !== 'retreat') ||
        (outcome.drinkLevel !== undefined && (outcome.penalty !== 'drink' || !isLevel(outcome.drinkLevel)))) return null;
    game.lastForfeit = {
      playerId: outcome.playerId,
      penalty: outcome.penalty,
      step: outcome.step,
      ...(outcome.drinkLevel !== undefined ? { drinkLevel: outcome.drinkLevel } : {}),
    };
  }
  const oldStart = version < 6 && actor.step === 0 && (raw.phase === 'opening' || raw.phase === 'target');
  const phase = oldStart ? 'roll' : raw.phase;
  if (
    phase !== 'roll' &&
    phase !== 'target' &&
    phase !== 'task' &&
    !(version === 7 && (phase === 'drink' || phase === 'empty')) &&
    phase !== 'won' &&
    phase !== 'finish'
  )
    return null;
  if (phase === 'won' ? raw.winnerId !== actor.id || actor.step !== 48 : raw.winnerId !== null)
    return null;
  game.phase = phase;
  game.winnerId = phase === 'won' ? actor.id : null;
  // A missed start deals one L1 card while the piece still waits on the start square.
  const missedStartCard = version === 7 && actor.step === 0 && game.lastMove?.start === true &&
    game.lastMove.roll >= 1 && game.lastMove.roll <= 5 &&
    (actor.startReady === true || (actor.startMisses ?? 0) >= 1);
  if (phase === 'task' && !inRange(actor.step, 1, 47) && !missedStartCard) return null;
  if (phase === 'finish' && actor.step !== 48) return null;
  if (phase === 'target' && actor.step === 0 && !missedStartCard) return null;
  if (version === 3) {
    if (!raw.board.every((t) => ['blank', 'lucky', 'trap'].includes(t))) return null;
    return phase === 'roll' || phase === 'won' ? game : dealLanding(game, deck, Math.random);
  }
  if (version === 4) {
    if (raw.board[0] !== 'start' || raw.board[48] !== 'finish' ||
      !raw.board.slice(1, 48).every(normalizeTaskKind)) return null;
  } else if (version === 5) {
    if (!raw.board.every((t) => isRecord(t) && normalizeTaskKind(t.kind) && isLevel(t.level))) return null;
  }
  const history = restoreDrawnTexts(raw, deck, version, cards, deckChanged);
  if (!history) return null;
  game.drawnTexts = history;
  if (oldStart) return game;
  const seatIds = (list: unknown): list is string[] =>
    Array.isArray(list) &&
    list.every((id) => players.some((p) => p.id === id)) &&
    new Set(list).size === list.length;
  if (!seatIds(raw.candidates)) return null;
  if (phase !== 'target' && raw.candidates.length) return null;
  if (phase === 'roll' || (phase === 'won' && raw.pending === null))
    return raw.pending === null && raw.selection === null ? game : null;

  if ((phase === 'drink' || phase === 'empty') && actor.step === 0) {
    const move = game.lastMove;
    if (
      !move?.start ||
      move.playerId !== actor.id ||
      move.roll < 1 ||
      move.roll > 5 ||
      (actor.startReady !== true && (actor.startMisses ?? 0) < 1) ||
      raw.pending !== null ||
      raw.selection !== null
    )
      return null;
    return game;
  }

  // Never trust a saved card as a source. Recover it from the selected deck or,
  // for an older save, replace the retired draw at the same position and turn.
  let group = game.board[actor.step];
  if (group.kind === 'start') {
    if (!missedStartCard) return null;
    group = { kind: 'interaction', level: 1 };
  } else if (group.kind === 'blank') return null;
  if (phase === 'drink' || phase === 'empty') {
    if (raw.pending !== null || raw.selection !== null || (phase === 'drink') !== (group.kind === 'drink')) return null;
    if (phase === 'empty' && drawPool(deck, group, actor.gender, game.rules, history).length)
      return reclassified ? dealLanding(game, deck, Math.random) : null;
    return game;
  }
  if (group.kind === 'drink') return version < 7 && phase !== 'won' ? dealLanding(game, deck, Math.random) : null;
  const stored = isRecord(raw.selection) && raw.selection.deckName === deck.name ? readTask(raw.selection.task) : null;
  // A recorded draw must still belong to this deck, actor and level range. Its priority
  // relative to other available cards can change after merging categories.
  const pool = deck.tasks.filter((t) => t.kind !== 'drink' && canLead(t.main, actor.gender) &&
    (version === 7 ? t.level >= group.level && t.level <= settings.maxLevel :
      t.level === group.level && (reclassified || t.kind === group.kind)));
  const task = stored && pool.find((t) => t.kind === stored.kind && t.level === stored.level &&
    t.text === stored.text && t.participants === stored.participants && t.main === stored.main && t.target === stored.target);
  if (!task) {
    if (version === 7) return null;
    return phase === 'won' ? game : dealLanding(game, deck, Math.random);
  }
  if (version === 7 && history[history.length - 1] !== task.text) return null;
  if (version < 7) game.drawnTexts = [...history.filter((text) => text !== task.text), task.text];
  game.selection = { task, deckName: deck.name };
  if (phase === 'target') {
    if (task.participants !== 2 || (task.target && task.target !== 'choose') || raw.candidates.length !== 2 ||
      raw.candidates.includes(actor.id) || raw.pending !== null) return null;
    return { ...game, candidates: raw.candidates };
  }
  const c = raw.pending;
  if (!isRecord(c) || !seatIds(c.participantIds) ||
    c.participantIds[0] !== actor.id || c.participantIds.length !== task.participants ||
    normalizeTaskKind(c.kind) !== task.kind || c.level !== task.level || c.participants !== task.participants) return null;
  const ids = c.participantIds;
  if (task.target && task.target !== 'choose' && task.target !== 'random') {
    const index = players.indexOf(actor);
    const partners = authoredPartners(task.target, actor, players[(index + 1) % 3], players[(index + 2) % 3], () => 0);
    if (partners.some((id, i) => id !== ids[i + 1])) return null;
  }
  // Older saves could already have awarded the win before the optional finish card.
  if (phase === 'won') return { ...game, selection: null, pending: null };
  const restored = withParticipants(game, ids);
  const pending = restored.pending!;
  if (c.declined !== undefined && c.declined !== true) return null;
  if (c.declined) pending.declined = true;
  // A pre-revision trio save may have shown a rotated cast. Accept its wording only
  // if the original deck card and one of the six real casts reproduce it exactly.
  if (!task.main && task.participants === 3 && deck.id.startsWith('trio-') && pending.text !== c.text) {
    for (let i = 0; i < players.length; i++) {
      for (const offset of [1, 2]) {
        const text = resolveTask(task, players, ids, [players[i], players[(i + offset) % 3], players[(i + 3 - offset) % 3]]);
        if (text === c.text) pending.text = text;
      }
    }
  }
  return restored;
}
