import type { ThemeLevel } from '../types/index.ts';
import { generateSpiralPath } from '../utils/gameLogic.ts';
import type { BoardLayout, BoardTile } from './rules.ts';

const path = generateSpiralPath();
const rows = Array.from({ length: 7 }, () => Array<number>(7));
path.forEach(({ r, c }, step) => { rows[r][c] = step; });
const lines = [path.map((_, step) => step), ...rows, ...rows.map((_, c) => rows.map(row => row[c]))];
const triples = new Map<string, number[]>();
for (const line of lines) {
  for (let i = 2; i < line.length; i++) {
    const triple = line.slice(i - 2, i + 1).sort((a, b) => a - b);
    triples.set(triple.join(','), triple);
  }
}
const neighbors = path.map((_, step) => [...triples.values()].filter(t => t.includes(step)).map(t => t.filter(i => i !== step)));

function makesThree<T>(values: readonly T[], step: number, value: T): boolean {
  return neighbors[step].some(([a, b]) => values[a] === value && values[b] === value);
}

export function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = 0; i < items.length - 1; i++) {
    const j = i + Math.floor(random() * (items.length - i));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

type Color = ThemeLevel | 'drink' | 'blank' | 'start';
type Specials = Pick<BoardLayout, 'drinks' | 'blanks'>;

// Enumerate the short middle ring once. Its task squares are all L3, so every run
// of up to two purple squares needs a drink or a blank before the next one.
function middleOptions(blankCount: number): Specials[] {
  const colors: (Color | undefined)[] = Array(49);
  const drinks: number[] = [];
  const blanks: number[] = [];
  const options: Specials[] = [];
  function visit(step: number) {
    if (step === 32 && drinks.length !== 1) return;
    if (step === 40) {
      if (drinks.length === 2 && blanks.length === blankCount) options.push({ drinks: [...drinks], blanks: [...blanks] });
      return;
    }
    if (40 - step < blankCount - blanks.length + 2 - drinks.length) return;
    for (const color of [3, 'drink', 'blank'] as const) {
      if (color === 'drink' && (drinks.length === (step < 32 ? 1 : 2) || colors[step - 1] === 'drink')) continue;
      if (color === 'blank' && blanks.length === blankCount) continue;
      if (makesThree(colors, step, color)) continue;
      colors[step] = color;
      const picked = color === 'drink' ? drinks : color === 'blank' ? blanks : null;
      picked?.push(step);
      visit(step + 1);
      picked?.pop();
      colors[step] = undefined;
    }
  }
  visit(24);
  return options;
}
const middleWithThree = middleOptions(3);
const middleWithFour = middleOptions(4);

function arrangeRing(levels: ThemeLevel[], colors: (Color | undefined)[], from: number, end: number): boolean {
  const steps = path.map((_, step) => step).slice(from, end);
  const visible = steps.filter(step => colors[step] === undefined);
  const hidden = steps.filter(step => colors[step] !== undefined);
  const preferred = levels.slice(from - 1, end - 1);
  const palette = [...new Set(preferred)];
  const left = new Map(palette.map(level => [level, preferred.filter(v => v === level).length]));
  function place(index: number): boolean {
    if (index === visible.length) return palette.every(level => visible.some(step => colors[step] === level));
    const step = visible[index];
    const first = preferred[step - from];
    for (const level of [first, ...palette.filter(value => value !== first)]) {
      const count = left.get(level)!;
      if (!count || makesThree(colors, step, level)) continue;
      colors[step] = level;
      left.set(level, count - 1);
      if (place(index + 1)) return true;
      left.set(level, count);
      colors[step] = undefined;
    }
    return false;
  }
  if (!place(0)) return false;
  for (const step of visible) levels[step - 1] = colors[step] as ThemeLevel;
  const unused = palette.flatMap(level => Array<ThemeLevel>(left.get(level)!).fill(level));
  hidden.forEach((step, i) => { levels[step - 1] = unused[i]; });
  return true;
}

export function spreadColors(levels: ThemeLevel[], outsideDrinks: number[], blankCount: number, random: () => number): BoardLayout {
  const extraOutside = blankCount === 4 && random() < 0.5;
  const middle = blankCount === 4 && !extraOutside ? middleWithFour : middleWithThree;
  const start = Math.floor(random() * middle.length);
  for (let offset = 0; offset < middle.length; offset++) {
    const option = middle[(start + offset) % middle.length];
    const drinks = [...outsideDrinks, ...option.drinks].sort((a, b) => a - b);
    if (drinks.some((step, i) => i > 0 && step - drinks[i - 1] === 1)) continue;
    const blanks = [...option.blanks];
    const colors: (Color | undefined)[] = Array(49);
    colors[0] = 'start';
    colors[48] = 5;
    colors.fill(3, 24, 40);
    for (const step of drinks) colors[step] = 'drink';
    for (const step of blanks) colors[step] = 'blank';
    if (drinks.some(step => makesThree(colors, step, 'drink'))) continue;
    if (extraOutside) {
      const free = path.map((_, step) => step).filter(step => step > 1 && colors[step] === undefined && !makesThree(colors, step, 'blank'));
      const extra = free[Math.floor(random() * free.length)];
      colors[extra] = 'blank';
      blanks.push(extra);
    }
    // The inner ring is the only mixed ring sharing a color with the middle.
    const arranged = [...levels];
    if (arrangeRing(arranged, colors, 40, 48) && arrangeRing(arranged, colors, 1, 24)) {
      return { levels: arranged, drinks, blanks: blanks.sort((a, b) => a - b) };
    }
  }
  throw new Error('棋盘无法满足三连限制');
}

// A checkerboard gives a valid starting assignment even for a single-kind deck.
// In random order, restore the preferred task types wherever the three-square rule permits.
export function spreadTaskKinds(board: BoardTile[], random: () => number): void {
  const steps = path.map((_, step) => step).filter(step => step > 0 && step < 48 &&
    (board[step].kind === 'interaction' || board[step].kind === 'penalty'));
  const first = steps[0];
  const firstKind = board[first].kind === 'penalty' ? 'penalty' : 'interaction';
  const otherKind = firstKind === 'penalty' ? 'interaction' : 'penalty';
  const parity = (step: number) => (path[step].r + path[step].c) % 2;
  const kinds = board.map((tile, step) => step === 48 ? 'finish' : tile.kind);
  for (const step of steps) kinds[step] = parity(step) === parity(first) ? firstKind : otherKind;
  for (const step of shuffle(steps, random)) {
    const preferred = board[step].kind;
    if (!makesThree(kinds, step, preferred)) kinds[step] = preferred;
  }
  for (const step of steps) {
    const tile = board[step];
    const kind = kinds[step];
    if (tile.kind !== 'start' && (kind === 'interaction' || kind === 'penalty')) board[step] = { kind, level: tile.level };
  }
}

export function validPattern(board: BoardTile[], checkColors: boolean): boolean {
  const kinds = board.map((tile, step) => step === 48 ? 'finish' : tile.kind);
  const colors = board.map(tile => tile.kind === 'interaction' || tile.kind === 'penalty' ? tile.level : tile.kind);
  return !kinds.some((kind, step) => makesThree(kinds, step, kind)) &&
    (!checkColors || !colors.some((color, step) => makesThree(colors, step, color)));
}
