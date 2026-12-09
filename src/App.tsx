import { useEffect, useState } from 'react';
import { BookOpen, ChevronLeft } from 'lucide-react';
import { HomeView } from './components/views/HomeView';
import { GameView } from './components/views/GameView';
import { Library } from './components/views/Library';
import { Lobby } from './components/views/Lobby';
import { IdentityFields } from './components/ProfileForm';
import { advance, publicGame, type GameAction } from './game/engine';
import { defaultMatchTheme, loadLocal, newDefaultMatch, saveLocal } from './game/local';
import { PLAYABLE_THEMES } from './data/defaultThemes';
import { COLORS } from './game/profile';
import { lineupIssue } from './game/trio';
import { inviteCode, useRoom } from './hooks/useRoom';
import './multiplayer.css';

type Page = 'home' | 'local' | 'match' | 'join' | 'library';
export default function App() {
  const [data, setData] = useState(() =>
    loadLocal({ getItem: (key) => localStorage.getItem(key) })
  );
  const [page, setPage] = useState<Page>(() =>
    inviteCode() ? 'join' : data.match ? 'match' : 'home'
  );
  const [returnTo, setReturnTo] = useState<Page>('home');
  const [code, setCode] = useState(inviteCode);
  const [error, setError] = useState('');
  const [storageWarning, setStorageWarning] = useState('');
  const net = useRoom();
  const [processingPhotos, setProcessingPhotos] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    try {
      saveLocal(localStorage, data);
      setStorageWarning('');
    } catch {
      setStorageWarning('浏览器存储空间不足或不可用。本次仍可游玩，关闭页面可能丢失本地进度。');
    }
  }, [data]);
  function go(next: Page) {
    setError('');
    net.client.clearError();
    if (next === 'library') setReturnTo(page);
    setPage(next);
    window.scrollTo(0, 0);
  }
  function leaveRoom() {
    if (
      net.room?.game &&
      net.room.game.phase !== 'won' &&
      !window.confirm('离开会结束本局，其他两位将回到等候室。确定离开？')
    )
      return;
    net.client.leave();
    setCode('');
    history.replaceState(null, '', location.pathname);
    go('home');
  }
  function startLocal() {
    try {
      const match = newDefaultMatch(data);
      setData((prev) => ({ ...prev, match }));
      go('match');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function playLocal(action: GameAction) {
    const current = data.match;
    if (!current) return;
    try {
      const game = advance(current.game, current.game.turnId, action, current.deck);
      setData((prev) => ({ ...prev, match: { ...current, game } }));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function localSetupView() {
    const issue =
      lineupIssue(data.drafts) ||
      (data.drafts.some((draft) => !draft.name.trim()) ? '请填写三位玩家的昵称。' : '');
    return (
      <section>
        <header className="page-bar">
          <button className="back" onClick={leaveRoom}>
            <ChevronLeft size={18} />
            返回大厅
          </button>
          <button className="back" onClick={() => go('library')}>
            <BookOpen size={16} />
            我的题库
          </button>
        </header>
        <h1 className="page-title">同屏玩家</h1>
        <div className="setup-list">
          {data.drafts.map((draft, index) => (
            <div className="profile-card" key={draft.id}>
              <div className="section-title">
                <h2>座位 {index + 1}</h2>
              </div>
              <div className="profile-form">
                <IdentityFields
                  value={draft}
                  onPhotoBusy={(pending) =>
                    setProcessingPhotos((previous) => {
                      const next = new Set(previous);
                      if (pending) next.add(draft.id);
                      else next.delete(draft.id);
                      return next;
                    })
                  }
                  color={COLORS[index]}
                  onChange={(patch) =>
                    setData((prev) => ({
                      ...prev,
                      drafts: prev.drafts.map((d) => (d.id === draft.id ? { ...d, ...patch } : d)),
                    }))
                  }
                />
              </div>
            </div>
          ))}
        </div>
        <div className="launch">
          <button
            className="primary wide"
            disabled={Boolean(issue) || processingPhotos.size > 0}
            onClick={startLocal}
          >
            开始游戏
          </button>
          {issue && (
            <p className="hint" role="status">
              {issue}
            </p>
          )}
        </div>
      </section>
    );
  }
  function content() {
    if (net.room && net.session) {
      const room = net.room;
      const self = net.session.id;
      if (!room.rules || !Array.isArray(room.deck?.groups) || room.seats.some((s) => 'ready' in s))
        return (
          <section className="reconnect">
            <h1>房间服务仍在使用旧版规则</h1>
            <p>请在主机重启房间服务，然后重新创建房间。</p>
            <button className="secondary" onClick={leaveRoom}>
              离开房间
            </button>
          </section>
        );
      if (room.game)
        return (
          <GameView
            game={room.game}
            seats={room.seats}
            self={self}
            locked={net.busy || net.status !== 'online'}
            paused={room.paused}
            canRestart={self === room.hostId}
            onExit={leaveRoom}
            onRestart={() => net.client.send({ op: 'again' })}
            onPlay={(action) => net.client.send({ op: 'play', action })}
          />
        );
      return (
        <Lobby
          room={room}
          self={self}
          flushProfiles={net.client.flushProfiles}
          busy={net.busy || net.status !== 'online'}
          exit={leaveRoom}
          send={(command) => {
            if (command.op === 'start') {
              const theme = defaultMatchTheme(data.themes);
              if (theme !== PLAYABLE_THEMES[0]) {
                const { id, name, tasks } = theme;
                net.client.send({ ...command, deck: { id, name, tasks } });
                return;
              }
            }
            net.client.send(command);
          }}
        />
      );
    }
    if (net.session)
      return (
        <section className="reconnect">
          <h1>正在找回座位…</h1>
          <p>房间 {net.session.code}</p>
          <button className="secondary" onClick={leaveRoom}>
            返回大厅
          </button>
        </section>
      );
    if (page === 'library')
      return (
        <Library
          themes={data.themes}
          referenceEdits={data.referenceEdits}
          update={(fn) => setData((prev) => ({ ...prev, themes: fn(prev.themes) }))}
          back={() => go(returnTo)}
        />
      );
    if (page === 'match' && data.match)
      return (
        <GameView
          game={publicGame(data.match.game)}
          canRestart
          onPlay={playLocal}
          onExit={() => go('home')}
          onRestart={() => {
            setData((prev) => ({ ...prev, match: null }));
            go('local');
          }}
        />
      );
    if (page === 'local') return localSetupView();
    if (page === 'join')
      return (
        <section>
          <header className="page-bar">
            <button className="back" onClick={leaveRoom}>
              <ChevronLeft size={18} />
              返回大厅
            </button>
          </header>
          <h1 className="page-title">加入房间</h1>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!net.busy && /^\d{6}$/.test(code)) net.client.enter({ type: 'join', code });
            }}
          >
            <label className="room-code-label">
              房间号
              <input
                className="code-input"
                inputMode="numeric"
                enterKeyHint="go"
                maxLength={6}
                value={code}
                placeholder="六位数字"
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
            </label>
            <button className="primary wide" disabled={net.busy || !/^\d{6}$/.test(code)}>
              {net.busy ? '正在连接…' : '进入等候室'}
            </button>
          </form>
        </section>
      );
    return (
      <HomeView
        resume={!!data.match}
        creating={net.busy}
        go={(next) => {
          if (next === 'create') {
            setError('');
            net.client.enter({ type: 'create' });
          } else go(next);
        }}
      />
    );
  }
  return (
    <main className="table-shell">
      <div className="table-app">
        {storageWarning && (
          <p role="status" className="notice">
            {storageWarning}
          </p>
        )}
        {(error || net.error) && (
          <p role="alert" className="notice error-text">
            {error || net.error}
          </p>
        )}
        {net.room && net.status === 'retrying' && (
          <p className="notice" role="status">
            连接中断，正在找回房间…
          </p>
        )}
        {content()}
      </div>
    </main>
  );
}
