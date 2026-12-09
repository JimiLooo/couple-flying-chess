import { shuffle, spreadColors } from './boardPattern.ts';
import { canLead } from './trio.ts';
import type { Gender, Task, TaskKind, ThemeLevel, TileType } from '../types/index.ts';

export const TILE_NAMES: Record<TileType, string> = {
  start: '起点',
  interaction: '互动',
  drink: '喝酒格',
  blank: '空白格',
  penalty: '趣味惩罚',
  finish: '终点挑战',
};
export interface TableRules {
  drink: boolean;
  maxLevel: ThemeLevel;
}
export const DEFAULT_RULES: TableRules = { drink: true, maxLevel: 5 };
export const LEVELS = [1, 2, 3, 4, 5] as const;
export function isLevel(value: unknown): value is ThemeLevel {
  return LEVELS.some((level) => level === value);
}

export function forfeitDrinkLabel(level: ThemeLevel): string {
  return ({ 1: '喝一口', 2: '喝两口', 3: '喝三口', 4: '喝一杯', 5: '不可拒绝' })[level];
}
export function readRules(raw: unknown): TableRules | null {
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('drink' in raw) ||
    !('maxLevel' in raw) ||
    typeof raw.drink !== 'boolean' ||
    !isLevel(raw.maxLevel)
  )
    return null;
  return { drink: raw.drink, maxLevel: raw.maxLevel };
}
export type TaskGroup = Pick<Task, 'kind' | 'level'>;
export type BoardTile = { kind: 'start' } | { kind: 'blank'; level: ThemeLevel } | TaskGroup;
export type DeckGroup = Pick<Task, 'kind' | 'level' | 'main'>;
export const NO_PLAYABLE_TASKS = '当前题包在本局设置下没有可用任务供每位主角抽取，请更换题包或调整玩法设置。';

/** Only group metadata crosses the wire in the lobby. */
export function taskGroups(tasks: readonly DeckGroup[]): DeckGroup[] {
  const groups = new Map<string, DeckGroup>();
  for (const { kind, level, main } of tasks) {
    groups.set(`${kind}/${level}/${main ?? ''}`, { kind, level, ...(main ? { main } : {}) });
  }
  return [...groups.values()];
}

// One entry per landing (steps 1–48). The 24/16/8-cell rings surround the finish.
const levelTemplate: ThemeLevel[] = [
  ...Array.from({ length: 23 }, (_, i): ThemeLevel => Math.floor(i / 2) % 2 === 0 ? 1 : 2),
  ...Array<ThemeLevel>(16).fill(3),
  3, 3, 4, 4, 5, 5, 4, 4, 5,
];
export interface BoardLayout {
  levels: ThemeLevel[];
  drinks: number[];
  blanks: number[];
}

type Zones = readonly (readonly [number, number])[];
// A random drink in each stretch gives the three rings four, two and one respectively.
const drinkZones: Zones = [[2, 7], [8, 12], [13, 18], [19, 23], [24, 31], [32, 39], [40, 47]];
const oldDrinkZones: Zones = [[2, 12], [13, 23], [24, 39], [40, 47]];

export function layoutOf(board: readonly BoardTile[]): BoardLayout {
  return {
    levels: board.flatMap((tile) => tile.kind === 'start' ? [] : [tile.level]),
    drinks: board.flatMap((tile, step) => tile.kind === 'drink' ? [step] : []),
    blanks: board.flatMap((tile, step) => tile.kind === 'blank' ? [step] : []),
  };
}

export function validRingLevels(levels: ThemeLevel[], cap: ThemeLevel): boolean {
  if (levels.length !== levelTemplate.length) return false;
  return [[0, 23], [23, 39], [39, 47], [47, 48]].every(([from, end]) => {
    const expected = levelTemplate.slice(from, end).map((level) => Math.min(level, cap)).sort();
    return levels.slice(from, end).sort().every((level, i) => level === expected[i]);
  });
}

export function validSpecialPositions({ drinks, blanks }: BoardLayout, enabled: boolean): boolean {
  if (!enabled) return drinks.length === 0 && blanks.length === 0;
  // Four-drink boards from an existing match have no blanks.
  const legacy = blanks.length === 0 && drinks.length === oldDrinkZones.length;
  const zones = legacy ? oldDrinkZones : drinkZones;
  if (!legacy && blanks.length !== 3 && blanks.length !== 4) return false;
  if (blanks.some(step => step < 2 || step >= 48)) return false;
  return drinks.length === zones.length && zones.every(([from, to], i) =>
    drinks[i] >= from && drinks[i] <= to && (i === 0 || drinks[i] - drinks[i - 1] > 1));
}

function pickDrinks(zones: Zones, random: () => number, oldDrinks?: number[], activeStep?: number): number[] {
  const picked: number[] = [];
  for (const [from, to] of zones) {
    const eligible = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((step) =>
      step > (picked[picked.length - 1] ?? -1) + 1 && (!oldDrinks || oldDrinks.includes(step)));
    picked.push(activeStep !== undefined && eligible.includes(activeStep)
      ? activeStep : eligible[Math.floor(random() * eligible.length)]);
  }
  return picked;
}

export function legacyDrinkPositions(random: () => number, oldDrinks?: number[], activeStep?: number): number[] {
  return pickDrinks(oldDrinkZones, random, oldDrinks, activeStep);
}

export function sampleLayout(drink: boolean, random: () => number): BoardLayout {
  const levels = [
    ...shuffle(levelTemplate.slice(0, 23), random), ...levelTemplate.slice(23, 39),
    ...shuffle(levelTemplate.slice(39, 47), random), levelTemplate[47],
  ];
  if (!drink) return { levels, drinks: [], blanks: [] };
  const outside = pickDrinks([...drinkZones.slice(0, 4), drinkZones[6]], random);
  const blankCount = random() < 0.5 ? 3 : 4;
  return spreadColors(levels, outside, blankCount, random);
}

const taskKinds: TaskKind[] = ['interaction', 'penalty'];

export function planBoard(
  tasks: readonly DeckGroup[], rules: TableRules, actor?: Gender, layout: BoardLayout = sampleLayout(rules.drink, () => 0.5),
): BoardTile[] | null {
  const allowed = taskGroups(tasks).filter(({ kind, level }) => level <= rules.maxLevel && kind !== 'drink');
  if (!allowed.some((t) => canLead(t.main, 'male')) || !allowed.some((t) => canLead(t.main, 'female'))) return null;
  const available = allowed.filter((t) => !actor || canLead(t.main, actor));
  const board: BoardTile[] = [{ kind: 'start' }];
  for (let step = 1; step <= 48; step++) {
    const level = Math.min(layout.levels[step - 1], rules.maxLevel) as ThemeLevel;
    if (rules.drink && layout.drinks.includes(step)) {
      board.push({ kind: 'drink', level });
      continue;
    }
    if (layout.blanks.includes(step)) {
      board.push({ kind: 'blank', level });
      continue;
    }
    const kinds = taskKinds.filter((kind) => available.some((t) => t.level === level && t.kind === kind));
    const ordinal = Math.floor((step - 1) / 2);
    const kind = kinds.length ? kinds[ordinal % kinds.length] : 'interaction';
    board.push({ kind, level });
  }
  return board;
}
