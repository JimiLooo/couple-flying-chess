export const TASK_KINDS = ['interaction', 'drink', 'penalty'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
export type TileType = 'start' | TaskKind | 'blank' | 'finish';
export type ThemeAudience = 'common' | 'male' | 'female';
export type Gender = 'male' | 'female';
export type ThemeLevel = 1 | 2 | 3 | 4 | 5;
export type TaskMain = 'male' | 'female1';
export const TARGET_MODES = ['choose', 'random', 'next', 'previous', 'male', 'otherFemale', 'self', 'all'] as const;
export type TargetMode = (typeof TARGET_MODES)[number];
export interface Task {
  main?: TaskMain;
  target?: TargetMode;
  kind: TaskKind;
  level: ThemeLevel;
  participants: 1 | 2 | 3;
  text: string;
}
export interface Theme {
  id: string;
  name: string;
  desc: string;
  audience: ThemeAudience;
  level?: ThemeLevel;
  tasks: Task[];
}
export interface ReferenceTheme extends Omit<Theme, 'tasks'> {
  tasks: string[];
}
export interface PathCoord {
  r: number;
  c: number;
}
