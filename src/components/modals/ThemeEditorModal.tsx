import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Wand2 } from 'lucide-react';
import { readTask, TASK_FORMAT } from '../../game/tasks';
import { LEVELS, TILE_NAMES } from '../../game/rules';
import { TASK_KINDS, type Task, type Theme } from '../../types';

interface ThemeEditorModalProps {
  isOpen: boolean;
  theme: Theme | null;
  onClose: () => void;
  onSaveMeta: (themeId: string, patch: Partial<Pick<Theme, 'name' | 'desc'>>) => void;
  onSaveTask: (themeId: string, task: Task, index: number | null) => void;
  onRemoveTask: (themeId: string, index: number) => void;
  onOpenAiImport: (themeId: string) => void;
}

export function ThemeEditorModal({
  isOpen,
  theme,
  onClose,
  onSaveMeta,
  onSaveTask,
  onRemoveTask,
  onOpenAiImport
}: ThemeEditorModalProps) {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [taskText, setTaskText] = useState('');
  const [kind, setKind] = useState<Task['kind']>('interaction');
  const [level, setLevel] = useState<Task['level']>(1);
  const [participants, setParticipants] = useState<Task['participants']>(3);
  const [index, setIndex] = useState<number | null>(null);
  const original = index === null ? undefined : theme?.tasks[index];
  const casting = original?.main ? { main: original.main, target: original.target } : {};
  const card = readTask({ ...casting, kind, level, participants, text: taskText });

  useEffect(() => {
    if (!isOpen || !theme) return;
    setName(theme.name);
    setDesc(theme.desc);
    setTaskText('');
    setKind('interaction');
    setLevel(1);
    setParticipants(3);
    setIndex(null);
  }, [isOpen, theme]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  const canSave = useMemo(() => name.trim().length > 0, [name]);

  if (!isOpen || !theme) return null;

  return (
    <div className="fixed inset-0 z-[130]">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div className="absolute bottom-0 left-0 right-0 bg-[#1C1C1E] rounded-t-[32px] p-6">
        <div className="w-12 h-1 bg-gray-600 rounded-full mx-auto mb-6" />
        <div className="flex justify-between items-center mb-5">
          <h3 className="text-xl font-bold text-white">编辑主题</h3>
          <button
            className="h-9 px-4 rounded-full bg-white text-black text-sm font-semibold ios-btn disabled:opacity-40"
            disabled={!canSave}
            onClick={() => {
              onSaveMeta(theme.id, { name: name.trim(), desc: desc.trim() });
              onClose();
            }}
          >
            保存
          </button>
        </div>

        <div className="space-y-4 max-h-[70vh] overflow-y-auto no-scrollbar pb-10">
          <div className="space-y-2">
            <div className="text-xs text-gray-400">主题名称</div>
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-full h-11 px-4 rounded-xl bg-[#2C2C2E] text-white outline-none border border-white/5 focus:border-white/20"
              maxLength={24}
            />
          </div>

          <div className="space-y-2">
            <div className="text-xs text-gray-400">描述</div>
            <input
              value={desc}
              onChange={e => setDesc(e.target.value)}
              className="w-full h-11 px-4 rounded-xl bg-[#2C2C2E] text-white outline-none border border-white/5 focus:border-white/20"
              maxLength={60}
            />
          </div>

          <div className="flex gap-2">
            <button
              className="flex-1 h-12 rounded-xl bg-gradient-to-r from-[#BF5AF2] via-[#FF375F] to-[#FF9F0A] text-white font-bold ios-btn shadow-[0_0_15px_rgba(255,55,95,0.3)] flex items-center justify-center gap-2 border-none"
              onClick={() => onOpenAiImport(theme.id)}
            >
              <Wand2 size={18} className="animate-pulse" />
              <span>AI 导入任务卡</span>
            </button>
          </div>

          <div className="space-y-2">
            <div className="text-xs text-gray-400">{index === null ? '新增任务卡' : `编辑第 ${index + 1} 张卡`}</div>
            <div className="card-fields">
              <label>类型<select value={kind} onChange={e => setKind(e.target.value as Task['kind'])}>
                {TASK_KINDS.map(k => <option key={k} value={k}>{TILE_NAMES[k]}</option>)}
              </select></label>
              <label>等级<select value={level} onChange={e => setLevel(Number(e.target.value) as Task['level'])}>
                {LEVELS.map(l => <option key={l} value={l}>L{l}</option>)}
              </select></label>
              <label>参与人数<select disabled={!!original?.target} value={participants} onChange={e => setParticipants(Number(e.target.value) as Task['participants'])}>
                {[1,2,3].map(n => <option key={n} value={n}>{n} 人</option>)}
              </select></label>
            </div>
            <div className="flex gap-2">
              <input
                value={taskText}
                onChange={e => setTaskText(e.target.value)}
                className="flex-1 h-11 px-4 rounded-xl bg-[#2C2C2E] text-white outline-none border border-white/5 focus:border-white/20"
                id="task-wording" aria-label="任务内容"
                placeholder="填写任务原文，可用 {当前玩家} 或 {搭档}"
                maxLength={500}
              />
              <button
                className="h-11 px-4 rounded-xl bg-white text-black font-bold ios-btn disabled:opacity-40 flex items-center justify-center gap-1"
                disabled={!card || (index === null && theme.tasks.length >= 300)}
                onClick={() => {
                  if (!card) return;
                  onSaveTask(theme.id, card, index);
                  setIndex(null);
                  setTaskText('');
                }}
              >
                <Plus size={18} />
                {index === null ? '添加' : '保存卡片'}
              </button>
            </div>
          </div>

          {taskText && !card && <p className="text-xs text-gray-400">{TASK_FORMAT}</p>}
          {theme.tasks.length >= 300 && <p className="text-xs text-gray-400">已达到 300 张上限。</p>}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs text-gray-400">任务卡列表</div>
              <div className="text-[10px] text-gray-500">{theme.tasks.length} 卡</div>
            </div>
            <div className="space-y-2">
              {theme.tasks.map((t, idx) => (
                <div
                  key={`${theme.id}_${idx}`}
                  className="p-3 bg-[#2C2C2E] rounded-xl flex gap-3 items-start border border-white/5"
                >
                  <div className="text-[11px] text-gray-500 mt-0.5">{idx + 1}</div>
                  <div className="flex-1 text-sm text-white leading-relaxed">
                    <small className="card-meta">{TILE_NAMES[t.kind]} · L{t.level} · {t.participants} 人</small>
                    {t.text}
                  </div>
                  <button className="text-xs text-gray-300" aria-label={`编辑第 ${idx + 1} 张卡`}
                    onClick={() => {
                      setIndex(idx); setTaskText(t.text); setParticipants(t.participants); setLevel(t.level); setKind(t.kind);
                      document.getElementById('task-wording')?.focus();
                    }}>编辑</button>
                  <button aria-label={`删除第 ${idx + 1} 张卡`}
                    className="h-8 w-8 rounded-lg bg-black/20 text-[#FF453A] ios-btn flex items-center justify-center"
                    onClick={() => onRemoveTask(theme.id, idx)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              {theme.tasks.length === 0 && (
                <div className="text-sm text-gray-500 bg-[#2C2C2E] rounded-xl p-4 border border-white/5">
                  还没有任务卡，先添加几条吧
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

