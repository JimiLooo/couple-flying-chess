import type { Gender, TargetMode, TaskMain } from '../types/index.ts';

export const SEAT_GENDERS = ['male', 'female', 'female'] as const;
export const DEFAULT_SEAT_NAMES = ['妙', '丽', '慧'] as const;
export const SEAT_COUNT = SEAT_GENDERS.length;

type GenderSeat = { gender: Gender };

/** The two female roles follow the seat order captured at the start of the round. */
export function trioRoles<T extends GenderSeat>(seats: readonly T[]): [T, T, T] | null {
  if (seats.length !== SEAT_COUNT) return null;
  const male = seats.find((seat) => seat.gender === 'male');
  const females = seats.filter((seat) => seat.gender === 'female');
  return male && females.length === 2 ? [male, females[0], females[1]] : null;
}

export function lineupIssue(seats: readonly GenderSeat[]): string {
  if (seats.length !== SEAT_COUNT) return '需要三位玩家到齐';
  return trioRoles(seats) ? '' : '开局需要一男两女，请调整玩家资料中的性别。';
}

export function targetSize(mode: TargetMode): 1 | 2 | 3 {
  if (mode === 'self') return 1;
  return mode === 'all' ? 3 : 2;
}

export function canLead(main: TaskMain | undefined, gender: Gender) {
  return !main || main === (gender === 'male' ? 'male' : 'female1');
}
