import type { Gender, TargetMode } from '../types/index.ts';

type Seat = { id: string; gender: Gender };

/** The input order is actor, next seat, previous seat. Random is sampled only when dealing. */
export function authoredPartners(mode: TargetMode, actor: Seat, next: Seat, previous: Seat, random: () => number): string[] {
  switch (mode) {
    case 'self': return [];
    case 'choose':
    case 'all': return [next.id, previous.id];
    case 'random': return [random() < 0.5 ? next.id : previous.id];
    case 'next': return [next.id];
    case 'previous': return [previous.id];
    case 'male': return [next.gender === 'male' ? next.id : previous.id];
    case 'otherFemale': {
      if (actor.gender !== 'female') throw new Error('这张卡需要女生作为主角');
      return [next.gender === 'female' ? next.id : previous.id];
    }
  }
}
