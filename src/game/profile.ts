import type { Gender, Task } from '../types/index.ts';
import { mergeTasks, readTask, TASK_FORMAT } from './tasks.ts';
import { isRetiredClassic } from '../data/retiredCards.ts';

export function validGender(value: unknown): value is Gender {
  return value === 'male' || value === 'female';
}

export const COLORS = ['#ff809e', '#78caff', '#e8b965'] as const;
export const AVATARS = ['fox', 'cat', 'panda', 'frog', 'owl', 'rabbit'] as const;
export const AVATAR_FACES: Record<string, string> = {
  fox: '🦊',
  cat: '🐱',
  panda: '🐼',
  frog: '🐸',
  owl: '🦉',
  rabbit: '🐰',
};

export interface PlayerIdentity {
  name: string;
  avatar: string;
  gender: Gender;
}

export interface TaskDeck {
  id: string;
  name: string;
  tasks: Task[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number, message: string): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw new Error(message);
  return value.trim();
}

export function validAvatar(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (AVATARS.some((key) => key === value) ||
      (value.length <= 65536 && /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value)))
  );
}

export function validateIdentity(value: unknown): PlayerIdentity {
  if (!isRecord(value)) throw new Error('请填写玩家资料');
  const name = text(value.name, 24, '昵称需要 1～24 个字符');
  if (!validAvatar(value.avatar)) throw new Error('请选择头像或重新上传照片');
  if (!validGender(value.gender)) throw new Error('请选择性别');
  return { name, avatar: value.avatar, gender: value.gender };
}

export function validateDeck(value: unknown): TaskDeck {
  if (!isRecord(value)) throw new Error('请选择题包');
  const { name, tasks } = value;
  const id = text(value.id, 128, '题包标识无效');
  if (isRetiredClassic(id)) throw new Error('经典主题已移除，请使用当前题库');
  if (!Array.isArray(tasks) || !tasks.length || tasks.length > 300)
    throw new Error('所选题包需包含 1～300 张任务卡');
  return {
    id,
    name: text(name, 64, '题包名称无效'),
    tasks: mergeTasks(
      [],
      tasks.map((raw) => {
        const task = readTask(raw);
        if (!task) throw new Error(TASK_FORMAT);
        return task;
      })
    ),
  };
}
