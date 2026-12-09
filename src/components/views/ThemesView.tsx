import { Theme } from '../../types';

interface ThemesViewProps {
  themes: Theme[];
  onCreateTheme: () => void;
  onEditTheme: (themeId: string) => void;
}

export function ThemesView({ themes, onCreateTheme, onEditTheme }: ThemesViewProps) {
  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto no-scrollbar">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-white">任务主题库</h2>
        <button
          className="h-9 px-4 rounded-full bg-white text-black text-sm font-semibold ios-btn"
          onClick={onCreateTheme}
        >
          新建主题
        </button>
      </div>
      <div className="space-y-3">
        {themes.map(theme => (
          <div
            key={theme.id}
            className="ios-card p-4 border border-white/5 ios-btn cursor-pointer"
            onClick={() => onEditTheme(theme.id)}
          >
            <div className="flex justify-between items-start">
              <div>
                <div className="text-white font-semibold">{theme.name}</div>
                <div className="text-xs text-gray-500 mt-1">{theme.desc}</div>
                {theme.level && <div className="mt-2 text-xs text-gray-400">原主题等级 L{theme.level}</div>}
              </div>
              <div className="bg-white/10 px-2 py-1 rounded text-[10px] text-gray-300">
                {theme.tasks.length}卡
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
