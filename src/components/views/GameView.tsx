import { useEffect, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { retreatStep, type GameState, type GameAction } from '../../game/engine';
import type { Seat } from '../../hooks/useRoom';
import { Avatar } from '../ProfileForm';
import { GameBoard } from '../GameBoard';
import { Dice } from '../Dice';
import { seatName } from '../../game/tasks';
import { TaskPanel } from '../TaskPanel';
import { Rulebook } from '../GameRules';
import { WinModal } from '../modals/WinModal';

interface Props {
  game: GameState;
  seats?: Seat[];
  self?: string;
  locked?: boolean;
  paused?: boolean;
  canRestart: boolean;
  onPlay: (action: GameAction) => void;
  onExit: () => void;
  onRestart: () => void;
}
function useMovement(move: GameState['lastMove']) {
  // The takeoff and the follow-up roll share a turn number, so the key needs the move itself.
  const sequence = move ? `${move.turnNumber}:${move.from}:${move.roll}:${move.path.length}` : null;
  const previous = useRef(sequence);
  const [display, setDisplay] = useState<{ id: string; step: number } | null>(null);
  useEffect(() => {
    if (previous.current === sequence) return;
    previous.current = sequence;
    if (!move || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(null);
      return;
    }
    const trace = [move.from, ...move.path];
    let i = 0;
    setDisplay({ id: move.playerId, step: trace[i] });
    const timer = window.setInterval(() => {
      i++;
      if (i < trace.length) setDisplay({ id: move.playerId, step: trace[i] });
      else {
        clearInterval(timer);
        setDisplay(null);
      }
    }, 150);
    return () => clearInterval(timer);
    // Room snapshots rebuild the move object even when this roll has not changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sequence]);
  return display;
}
export function GameView({
  game,
  seats,
  self,
  locked = false,
  paused = false,
  canRestart,
  onPlay,
  onExit,
  onRestart,
}: Props) {
  const actor = game.players.find((p) => p.id === game.turnId)!;
  const canStart = game.phase === 'roll' && actor.step === 0 && actor.startReady === true;
  const failedStart = game.lastMove?.start === true && actor.step === 0;
  const missedStart = game.phase === 'drink' && failedStart;
  const missedStartEmpty = game.phase === 'empty' && failedStart;
  const outcome = game.lastForfeit;
  const settledBy = outcome && game.players.find((p) => p.id === outcome.playerId);
  const stepLabel = (step: number) => (step === 0 ? '起点' : `第 ${step} 格`);
  const result = outcome && settledBy && `${seatName(settledBy, game.players)}${outcome.penalty === 'retreat' ? `已回退到${stepLabel(outcome.step)}` : `放弃，留在${stepLabel(outcome.step)}`}。`;
  const move = game.lastMove;
  const landedOnBlank = move && move.path.length > 0 && game.board[move.path[move.path.length - 1]].kind === 'blank';
  const actorIndex = game.players.indexOf(actor);
  const next = game.players[(actorIndex + 1) % game.players.length];
  const statusLabel = (id: string) => {
    if (seats?.some((s) => s.id === id && !s.online)) return '等待重连';
    return id === self ? '我' : '';
  };
  const winner = game.players.find((p) => p.id === game.winnerId);
  const mine = (id: string) => !self || self === id;
  const animated = useMovement(game.lastMove);
  const blocked = paused || locked || Boolean(animated);
  return (
    <section className="game-screen">
      <header className="page-bar">
        <button className="back" onClick={onExit}>
          <ChevronLeft size={19} />
          {self ? '离开房间' : '返回大厅'}
        </button>
        <span>
          {self ? '联机房间' : '同屏对局'} · {game.players.length} 人
        </span>
      </header>
      <div className="turn-title">
        <div>
          <p className="eyebrow">第 {game.turnNumber} 回合</p>
          <h1>{winner ? '本局结束' : `${actor.name} 的回合`}</h1>
        </div>
        {!winner && next && (
          <small>
            下一位
            <br />
            <b>{next.name}</b>
          </small>
        )}
      </div>
      <div className="seat-strip" aria-label="玩家顺序">
        {game.players.map((p) => (
          <div key={p.id} className={p.id === game.turnId ? 'active' : ''}>
            <Avatar value={p.avatar} color={p.color} />
            <span>{p.name}</span>
            {seats && <small>{statusLabel(p.id)}</small>}
          </div>
        ))}
      </div>
      <GameBoard
        board={game.board}
        players={game.players}
        turnId={game.turnId}
        animated={animated}
      />
      {paused && (
        <p className="notice" role="status">
          对局已暂停，等待离线玩家重连。
        </p>
      )}
      <div className="play-panel">
        <div className="roll-row">
          <div className="die-wrap" aria-hidden="true">
            <Dice isRolling={!!animated} result={game.lastMove?.roll || 1} />
          </div>
          <div className="roll-info">
            <b data-testid="roll-number" data-sequence={game.lastMove?.turnNumber ?? 0}>
              {game.lastMove
                ? `${game.players.find((p) => p.id === game.lastMove?.playerId)?.name} ${
                    game.lastMove.roll === 0 ? '出发' : `掷出 ${game.lastMove.roll} 点`
                  }`
                : '等待第一掷'}
            </b>
            <span>
              {animated
                ? '棋子移动中…'
                : game.phase === 'roll'
                  ? canStart
                    ? '准备出发，点「出发」上棋'
                    : mine(actor.id)
                      ? '轮到你掷骰'
                      : '等待' + actor.name + '掷骰'
                  : game.phase === 'won' || game.phase === 'finish'
                    ? '已到达终点'
                    : '处理落点任务'}
            </span>
          </div>
            <button
            className="primary"
              aria-label={canStart ? '出发' : '掷骰子'}
              disabled={blocked || !mine(actor.id) || game.phase !== 'roll'}
              onClick={() => onPlay(canStart ? { type: 'start' } : { type: 'roll' })}
          >
              {canStart ? '出发' : '掷骰子'}
          </button>
        </div>
        {!animated && !game.lastMove && game.turnNumber === 1 && (
          <p className="hint" role="status">初始饮酒提示：一杯酒四口。</p>
        )}
        {!animated && landedOnBlank && <p className="hint" role="status">落在空白格，轮到{actor.name}掷骰。</p>}
        {!animated && failedStart && (game.phase === 'task' || game.phase === 'target') && (
          <p className="hint" role="status">没摇到 6，先处理这张 L1 任务。</p>
        )}
        {!animated && game.phase === 'roll' && game.lastMove?.start && game.lastMove.roll === 0 &&
          game.lastMove.turnNumber === game.turnNumber && actor.airborne && (
          <p className="hint" role="status">已起飞，本回合再掷一次。</p>
        )}
        {!winner && result && <p className="hint" role="status">{result}</p>}
        {!animated && (game.phase === 'drink' || game.phase === 'empty') && (
          <section className="decision task-panel" aria-live="polite" data-testid="landing-rule">
            <h2>
              {game.phase === 'drink'
                ? missedStart ? '起步失败' : '喝酒格'
                : missedStartEmpty ? 'L1 题已抽完' : '本格及更高等级的题已抽完'}
            </h2>
            {game.phase === 'drink' && (
              <p className="card-text">
                {missedStart ? '没摇到 6，抽一张 L1 任务。' : '喝半杯酒，不能拒绝。'}
              </p>
            )}
            {missedStartEmpty && (
              <p className="card-text">题包里能抽的题都已用过，直接换下一位。</p>
            )}
            {mine(actor.id) ? <div className="row-actions">
              <button className="primary" disabled={blocked} onClick={() => onPlay({ type: 'respond', accept: true })}>
                {game.phase === 'drink' ? (missedStart ? '确定' : '喝半杯酒') : actor.step === 48 ? '结算终点' : '下一位'}
              </button>
            </div> : <small>等待{seatName(actor, game.players)}结算。</small>}
          </section>
        )}
        {!animated && game.phase === 'target' && (
          <section className="decision">
            <h2>
              {actor.step !== 0 && game.candidates.every(
                (id) => game.players.find((p) => p.id === id)?.step === actor.step
              )
                ? '选择同格搭档'
                : '选择一位搭档'}
            </h2>
            {game.targetText && <p className="card-text" data-testid="target-text">{game.targetText}</p>}
            <p>{mine(actor.id) ? '邀请一位玩家一起完成这张双人卡。' : `等待${actor.name}选择。`}</p>
            <div className="target-list">
              {game.candidates.map((id) => {
                const p = game.players.find((x) => x.id === id)!;
                return (
                  <button
                    key={id}
                    disabled={blocked || !mine(actor.id)}
                    onClick={() => onPlay({ type: 'target', id })}
                  >
                    <Avatar value={p.avatar} color={p.color} size={27} />
                    {seatName(p, game.players)}
                  </button>
                );
              })}
            </div>
            {game.targetLevel === 5 && <small>L5 任务不能拒绝，必须完成。</small>}
            {mine(actor.id) && game.targetLevel !== 5 && (
              <div className="row-actions">
                {actor.step > 0 && (
                  <button className="secondary" disabled={blocked} onClick={() => onPlay({ type: 'forfeit', penalty: 'retreat' })}>
                    {retreatStep(game) === 0 ? '回到起点' : `回退到第 ${retreatStep(game)} 格`}
                  </button>
                )}
                <button className="secondary" disabled={blocked} onClick={() => onPlay({ type: 'forfeit', penalty: 'drink' })}>
                  放弃
                </button>
                {actor.step === 0 && (
                  <button className="secondary" disabled={blocked} onClick={() => onPlay({ type: 'ready' })}>
                    出发
                  </button>
                )}
              </div>
            )}
          </section>
        )}
        {!animated && (game.phase === 'task' || game.phase === 'finish') && (
          <TaskPanel game={game} self={self} blocked={blocked} onPlay={onPlay} />
        )}
        {!animated && winner && (
          <WinModal
            winner={winner}
            canRestart={canRestart}
            locked={locked || paused}
            waitMessage={paused ? '等待三人全部在线后再开一局' : ''}
            onExit={onExit}
            onRestart={onRestart}
          >
            {result && <p className="hint" role="status">{result}</p>}
          </WinModal>
        )}
      </div>
      <Rulebook />
    </section>
  );
}
