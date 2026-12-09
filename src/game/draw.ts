import type { Gender, Task } from '../types/index.ts';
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
