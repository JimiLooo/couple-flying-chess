import { useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import type { ReferenceTheme, Theme } from '../../types';
import { mergeTasks } from '../../game/tasks';
import { ThemesView } from './ThemesView';
import { ThemeCreateModal } from '../modals/ThemeCreateModal';
import { ThemeEditorModal } from '../modals/ThemeEditorModal';
import { AiImportModal } from '../modals/AiImportModal';

export function Library({
  themes,
  referenceEdits,
  update,
  back,
}: {
  themes: Theme[];
  referenceEdits: ReferenceTheme[];
  update: (fn: (themes: Theme[]) => Theme[]) => void;
  back: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const theme = themes.find((t) => t.id === editing) || null;
  const patch = (id: string, fn: (old: Theme) => Theme) =>
    update((items) => items.map((t) => (t.id === id ? fn(t) : t)));
  return (
    <section className="library">
      <button className="back" onClick={back}>
        <ChevronLeft size={18} />
        返回
      </button>
      <ThemesView
        themes={themes}
        onCreateTheme={() => setCreating(true)}
        onEditTheme={setEditing}
      />
      <p className="hint">旧自定义文本卡会暂标为「互动 · L5」，可在主题里逐张编辑。</p>
      {referenceEdits.length > 0 && <details className="reference-library">
        <summary>我的旧版修改</summary>
        <p className="hint">以前保存的个人修改。</p>
        {referenceEdits.map((ref, i) => (
          <details key={i}>
            <summary>
              {ref.name}
               · {ref.tasks.length} 张
            </summary>
            <ol>
              {ref.tasks.map((task, n) => (
                <li key={n}>{task}</li>
              ))}
            </ol>
          </details>
        ))}
      </details>}
      <ThemeCreateModal
        isOpen={creating}
        onClose={() => setCreating(false)}
        onCreate={(input) => {
          const id =
            globalThis.crypto?.randomUUID?.() ??
            `user_${Date.now()}_${Math.random().toString(36).slice(2)}`;
          update((old) => [...old, { id, ...input, audience: 'common', tasks: [] }]);
          setCreating(false);
          setEditing(id);
        }}
      />
      <ThemeEditorModal
        isOpen={!!theme && !importing}
        theme={theme}
        onClose={() => setEditing(null)}
        onSaveMeta={(id, meta) => patch(id, (t) => ({ ...t, ...meta }))}
        onSaveTask={(id, task, index) =>
          patch(id, (t) => ({
            ...t,
            tasks:
              index === null
                ? mergeTasks(t.tasks, [task])
                : mergeTasks(
                    [],
                    t.tasks.map((old, i) => (i === index ? task : old))
                  ),
          }))
        }
        onRemoveTask={(id, index) =>
          patch(id, (t) => ({ ...t, tasks: t.tasks.filter((_, i) => i !== index) }))
        }
        onOpenAiImport={() => setImporting(true)}
      />
      <AiImportModal
        isOpen={importing}
        themeName={theme?.name ?? ''}
        existing={theme?.tasks ?? []}
        onClose={() => setImporting(false)}
        onImport={(tasks, mode) => {
          if (theme)
            patch(theme.id, (t) => ({
              ...t,
              tasks: mergeTasks(mode === 'replace' ? [] : t.tasks, tasks),
            }));
        }}
      />
    </section>
  );
}
