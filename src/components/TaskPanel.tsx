import { retreatStep, type GameAction, type GameState } from '../game/engine';
import { seatName } from '../game/tasks';
import { forfeitDrinkLabel, TILE_NAMES } from '../game/rules';

interface Controls {
  game: GameState;
  blocked: boolean;
  onPlay: (action: GameAction) => void;
}

export function ForfeitChoices({ game, blocked, onPlay }: Controls) {
  const actor = game.players.find((p) => p.id === game.turnId)!;
  const back = retreatStep(game);
  const level = game.pending?.level ?? game.targetLevel ?? 1;
  const drinkLabel = game.rules.drink ? forfeitDrinkLabel(level) : '喝水';
  return <>
    <div className="row-actions">
      <button className="secondary" disabled={blocked} onClick={() => onPlay({ type: 'forfeit', penalty: 'retreat' })}>
        {back === 0 ? '回退到起点' : `回退到第 ${back} 格`}
      </button>
      <button className="secondary" disabled={blocked} onClick={() => onPlay({ type: 'forfeit', penalty: 'drink' })}>
        {drinkLabel} · {actor.step === 48 ? '留在终点' : '留在本格'}
      </button>
    </div>
    {actor.step === 48 && <small>回退后继续比赛，留在终点则获胜。</small>}
  </>;
}

export function TaskPanel({
  game,
  self,
  blocked,
  onPlay,
}: {
  game: GameState;
  self?: string;
  blocked: boolean;
  onPlay: (action: GameAction) => void;
}) {
  const card = game.pending;
  if (!card) return null;
  const actor = game.players.find((p) => p.id === game.turnId)!;
  const tile = game.board[actor.step];
  const members = card.participantIds.map((id) => game.players.find((p) => p.id === id)!);
  const actorHere = !self || self === actor.id;
  const finish = game.phase === 'finish';
  const memberNames = members.map((p) => seatName(p, game.players)).join('、');
  const partners = members.slice(1).map((p) => seatName(p, game.players)).join('、');
  const castLabel = card.main
    ? ` · 主角 ${seatName(actor, game.players)}${partners ? ` · 搭档 ${partners}` : ''}`
    : finish ? ` · ${memberNames}` : '';
  if (card.declined) return (
    <section className="decision task-panel" aria-label="放弃任务结算" aria-live="polite">
      <h2>已放弃任务</h2>
      {actorHere ? <>
        <p>{seatName(actor, game.players)}选择本回合的结算方式。</p>
        <ForfeitChoices game={game} blocked={blocked} onPlay={onPlay} />
      </> : <p>等待{seatName(actor, game.players)}选择结算方式。</p>}
    </section>
  );
  return (
    <section className="decision task-panel" data-testid="task-card">
      <p className="eyebrow" data-kind={card.kind}>
        {TILE_NAMES[card.kind]} · L{card.level} · {card.participants} 人
      </p>
      <h2>
        {finish ? '终点挑战' : `${memberNames} 的任务`}
      </h2>
      <small>来自{card.deckName}{castLabel}</small>
      <p data-testid="task-text" className="card-text">
        {card.text}
      </p>
      {tile.kind !== 'start' && card.level > tile.level && <small>L{tile.level} 起抽，本次抽到 L{card.level}。</small>}
      <div className="row-actions">
        {actorHere && (
          <button
            className="primary"
            disabled={blocked}
            onClick={() => onPlay({ type: 'respond', accept: true })}
          >
            {finish ? '完成终点挑战' : '完成任务'}
          </button>
        )}
        {actorHere && !finish && card.level < 5 && actor.step > 0 && (
          <button
            className="secondary"
            disabled={blocked}
            onClick={() => onPlay({ type: 'forfeit', penalty: 'retreat' })}
          >
            {retreatStep(game) === 0 ? '回到起点' : `回退到第 ${retreatStep(game)} 格`}
          </button>
        )}
        {actorHere && !finish && card.level < 5 && (
          <button
            className="secondary"
            disabled={blocked}
            onClick={() => onPlay({ type: 'forfeit', penalty: 'drink' })}
          >
            放弃
          </button>
        )}
        {actorHere && actor.step === 0 && (
          <button
            className="secondary"
            disabled={blocked}
            onClick={() => onPlay({ type: 'ready' })}
          >
            出发
          </button>
        )}
      </div>
      {card.level === 5 && <small>L5 任务不能拒绝，必须完成。</small>}
      {!actorHere && <small>等待{seatName(actor, game.players)}完成任务</small>}
    </section>
  );
}
