import { TASK_KINDS, TARGET_MODES, type Gender, type Task, type TaskKind } from '../types/index.ts';
import { isLevel } from './rules.ts';
import { targetSize, trioRoles } from './trio.ts';

const rolePattern = /\{(男生|女生[12]|当前玩家|搭档|第三人)\}/g;
export const TASK_FORMAT =
  '每张卡需填写类型、L1～L5、1～3 人和 1～500 字的任务。普通双人卡可用 {搭档}，三人卡可用 {第三人}。带主角的卡还需设置与人数相符的搭档规则。';

// Accept the retired kind at the import/save boundary so old cards remain playable.
export function normalizeTaskKind(value: unknown): TaskKind | undefined {
  if (value === 'adult') return 'interaction';
  return TASK_KINDS.find((kind) => kind === value);
}

export function readTask(raw: unknown): Task | null {
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('kind' in raw) ||
    !('level' in raw) ||
    !('participants' in raw) ||
    !('text' in raw) ||
    typeof raw.text !== 'string'
  )
    return null;
  const { level, participants } = raw;
  const kind = normalizeTaskKind(raw.kind);
  const text = raw.text.trim();
  const main = 'main' in raw ? raw.main : undefined;
  const target = 'target' in raw ? TARGET_MODES.find((mode) => mode === raw.target) : undefined;
  if ('main' in raw || 'target' in raw) {
    if ((main !== 'male' && main !== 'female1') || !target || targetSize(target) !== participants ||
        ((target === 'male' || target === 'otherFemale') && main !== 'female1')) return null;
  }
  if (
    !kind ||
    !isLevel(level) ||
    (participants !== 1 && participants !== 2 && participants !== 3) ||
    !text ||
    text.length > 500 ||
    /[{}]/.test(text.replace(rolePattern, '')) ||
    (participants < 3 && (text.includes('{第三人}') || (!main && /\{(?:男生|女生[12])\}/.test(text)))) ||
    (participants < 2 && text.includes('{搭档}'))
  )
    return null;
  return { kind, level, participants, text, ...(target && (main === 'male' || main === 'female1') ? { main, target } : {}) };
}

export function mergeTasks(existing: Task[], added: Task[]): Task[] {
  const cards = new Map<string, Task>();
  for (const t of [...existing, ...added])
    cards.set(JSON.stringify([t.kind, t.level, t.participants, t.text, t.main, t.target]), t);
  return [...cards.values()];
}
interface TaskPlayer {
  id: string;
  name: string;
  gender: Gender;
}
export function seatName(player: TaskPlayer, seats: readonly TaskPlayer[]) {
  const index = seats.findIndex((seat) => seat.id === player.id);
  return seats.some((other) => other.id !== player.id && other.name === player.name)
    ? `${player.name}（${index + 1}号位）`
    : player.name;
}
export function resolveTask(
  task: Task, seats: readonly TaskPlayer[], participantIds: string[],
  priorCast?: [TaskPlayer, TaskPlayer, TaskPlayer],
) {
  const fixed = priorCast ?? trioRoles(seats);
  if (!fixed) throw new Error('开局需要一男两女');
  const [male, first, second] = fixed;
  const swap = task.main === 'female1' && participantIds[0] === second.id;
  const names = Object.fromEntries(seats.map((p) => [p.id, seatName(p, seats)]));
  const roles: Record<string, string> = {
    男生: male.id,
    女生1: swap ? second.id : first.id,
    女生2: swap ? first.id : second.id,
    当前玩家: participantIds[0],
    搭档: participantIds[1],
    第三人: participantIds[2],
  };
  return task.text.replace(rolePattern, (token, role: string) => names[roles[role]] ?? token);
}
