import { useEffect, useMemo, useState } from 'react';
import type { Task } from '../../types';
import { mergeTasks, readTask, TASK_FORMAT } from '../../game/tasks';

interface AiImportModalProps {
  isOpen: boolean;
  themeName: string;
  existing: Task[];
  onClose: () => void;
  onImport: (tasks: Task[], mode: 'append' | 'replace') => void;
}

export function AiImportModal({ isOpen, themeName, existing, onClose, onImport }: AiImportModalProps) {
  const [mode, setMode] = useState<'append' | 'replace'>('append');
  const [jsonText, setJsonText] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setMode('append');
    setJsonText('');
    setError('');
    setCopied(false);
  }, [isOpen]);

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

  const prompt = useMemo(() => [
    '为趣味飞行棋主题「' + themeName + '」设计 20 张有具体动作的中文任务卡。',
    '牌面含 kind（interaction 互动、drink 酒桌、penalty 趣味惩罚）、level（1～5）、participants（1～3）和 text（1～500 字）。',
    '可用 {当前玩家}，双人或三人可用 {搭档}，三人还可用 {第三人} 或 {男生}、{女生1}、{女生2}。酒桌题可用茶水，难度不增加饮量。',
    '只输出包含 tasks 数组的 JSON，每张卡都填写以上四个字段。',
  ].join('\n'), [themeName]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[140]">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="absolute bottom-0 left-0 right-0 bg-[#1C1C1E] rounded-t-[32px] p-6">
        <div className="w-12 h-1 bg-gray-600 rounded-full mx-auto mb-6" />

        <div className="flex items-center justify-between mb-4">
          <h3 className="text-xl font-bold bg-gradient-to-r from-[#BF5AF2] to-[#FF375F] bg-clip-text text-transparent">
            AI 智能导入
          </h3>
          <button
            className={`h-9 px-4 rounded-full font-semibold ios-btn transition-all duration-300 ${
              copied 
                ? 'bg-green-500 text-white' 
                : 'bg-white text-black shadow-[0_0_10px_rgba(255,255,255,0.2)]'
            }`}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(prompt);
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? '已复制' : '复制提示词'}
          </button>
        </div>

        <div className="space-y-4 max-h-[70vh] overflow-y-auto no-scrollbar pb-10">
          <div className="space-y-2">
            <div className="text-xs text-gray-400">提示词（复制后可按喜好修改）</div>
            <textarea
              value={prompt}
              readOnly
              className="w-full h-36 p-4 rounded-xl bg-[#2C2C2E] text-gray-200 outline-none border border-white/5 resize-none"
            />
          </div>

          <div className="space-y-2">
            <div className="text-xs text-gray-400">粘贴 AI 返回的 JSON</div>
            <textarea
              value={jsonText}
              onChange={e => setJsonText(e.target.value)}
              className="w-full h-40 p-4 rounded-xl bg-[#2C2C2E] text-white outline-none border border-white/5 focus:border-[#FF375F]/50 transition-colors resize-none"
              placeholder="粘贴包含 tasks 数组的 JSON"
            />
          </div>

          <div className="space-y-2">
            <div className="text-xs text-gray-400">导入方式</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                className={`h-10 rounded-xl text-sm font-semibold ios-btn border ${
                  mode === 'append'
                    ? 'bg-white text-black border-white'
                    : 'bg-[#2C2C2E] text-gray-200 border-white/5'
                }`}
                onClick={() => setMode('append')}
              >
                追加
              </button>
              <button
                className={`h-10 rounded-xl text-sm font-semibold ios-btn border ${
                  mode === 'replace'
                    ? 'bg-white text-black border-white'
                    : 'bg-[#2C2C2E] text-gray-200 border-white/5'
                }`}
                onClick={() => setMode('replace')}
              >
                覆盖
              </button>
            </div>
          </div>

          {error && <div className="text-sm text-[#FF453A]">{error}</div>}

          <div className="flex gap-3 pt-1">
            <button
              className="flex-1 h-12 rounded-full bg-[#3A3A3C] text-gray-200 font-bold text-sm ios-btn"
              onClick={onClose}
            >
              取消
            </button>
            <button
              className="flex-1 h-12 rounded-full bg-gradient-to-r from-[#BF5AF2] to-[#FF375F] text-white font-bold text-sm ios-btn shadow-lg"
              onClick={() => {
                setError('');
                const raw = jsonText.trim();
                if (!raw) {
                  setError('请粘贴 JSON');
                  return;
                }

                try {
                  const parsed: unknown = JSON.parse(raw);

                  const isRecord = (v: unknown): v is Record<string, unknown> =>
                    !!v && typeof v === 'object' && !Array.isArray(v);

                  const list: unknown[] | null =
                    Array.isArray(parsed)
                      ? parsed
                      : isRecord(parsed) && Array.isArray(parsed.tasks)
                        ? parsed.tasks
                        : null;

                  if (!list) {
                    setError('JSON 格式不正确：需要数组或包含 tasks 数组的对象');
                    return;
                  }

                  const tasks: Task[] = [];
                  for (const [index, item] of list.entries()) {
                    const task = readTask(item);
                    if (!task) {
                      setError('第 ' + (index + 1) + ' 张卡格式有误。' + TASK_FORMAT);
                      return;
                    }
                    tasks.push(task);
                  }

                  if (tasks.length === 0) {
                    setError('没有解析到任何任务卡文本');
                    return;
                  }

                  if (mergeTasks(mode === 'append' ? existing : [], tasks).length > 300) {
                    setError('一个主题最多保存 300 张卡，请减少任务数量。');
                    return;
                  }
                  onImport(tasks, mode);
                  onClose();
                } catch {
                  setError('JSON 解析失败：请确认粘贴的是完整 JSON 且没有多余字符');
                }
              }}
            >
              导入
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
