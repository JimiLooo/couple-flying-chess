import type { Gender, Task, ThemeLevel } from '../types/index.ts';
import type { TaskDeck } from './profile.ts';
import type { TableRules, TaskGroup } from './rules.ts';
import { canLead } from './trio.ts';

export interface Selection {
  task: Task;
  deckName: string;
}

export function drawPool(deck: TaskDeck, tile: TaskGroup, actor: Gender, rules: TableRules, drawnTexts: readonly string[]): Task[] {
  if (tile.kind === 'drink') return [];
  const used = new Set(drawnTexts);
  const available = deck.tasks.filter((t) => !used.has(t.text) && canLead(t.main, actor) &&
    t.kind !== 'drink' && t.level >= tile.level && t.level <= rules.maxLevel);
  for (let level = tile.level; level <= rules.maxLevel; level++) {
    const sameLevel = available.filter((t) => t.level === level);
    if (!sameLevel.length) continue;
    const sameKind = sameLevel.filter((t) => t.kind === tile.kind);
    return sameKind.length ? sameKind : sameLevel;
  }
  return [];
}

export function drawCard(deck: TaskDeck, tile: TaskGroup, actor: Gender, rules: TableRules, drawnTexts: string[], random: () => number) {
  const pool = drawPool(deck, tile, actor, rules, drawnTexts);
  if (!pool.length) return null;
  const task = pool[Math.floor(random() * pool.length)];
  return { selection: { task, deckName: deck.name }, drawnTexts: [...drawnTexts, task.text] };
}

/** Kind-agnostic draw from the lowest still-available level at or above `level` (start-failure penalty). */
export function drawLevelCard(
  deck: TaskDeck, level: ThemeLevel, actor: Gender, rules: TableRules, drawnTexts: string[], random: () => number
) {
  const used = new Set(drawnTexts);
  const available = deck.tasks.filter((t) => !used.has(t.text) && canLead(t.main, actor) &&
    t.kind !== 'drink' && t.level >= level && t.level <= rules.maxLevel);
  if (!available.length) return null;
  const floor = Math.min(...available.map((t) => t.level));
  const pool = available.filter((t) => t.level === floor);
  const task = pool[Math.floor(random() * pool.length)];
  return { selection: { task, deckName: deck.name }, drawnTexts: [...drawnTexts, task.text] };
}
