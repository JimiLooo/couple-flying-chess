import { useState } from 'react';
import { CircleDashed, Drama, Flag, MessagesSquare, Trophy, Wine, type LucideIcon } from 'lucide-react';
import type { TileType } from '../types';
import type { GameState } from '../game/engine';
import { LEVELS, TILE_NAMES } from '../game/rules';
import { generateSpiralPath } from '../utils/gameLogic';
import { Avatar } from './ProfileForm';

const tileIcons: Record<TileType, LucideIcon> = {
  start: Flag, interaction: MessagesSquare, penalty: Drama, drink: Wine, blank: CircleDashed, finish: Trophy,
};
const legendKinds = ['interaction', 'penalty', 'drink', 'blank'] as const;
const coordinates = generateSpiralPath();
const cells = Array.from({ length: 49 }, (_, i) =>
  coordinates.findIndex((p) => p.r === Math.floor(i / 7) && p.c === i % 7)
);
export function GameBoard({
  board,
  players: pieces,
  turnId,
  animated,
}: Pick<GameState, 'board' | 'players' | 'turnId'> & {
  animated: { id: string; step: number } | null;
}) {
  const [shown, setShown] = useState<number | null>(null);
  const occupants = (index: number) =>
    pieces.filter((p) => (animated?.id === p.id ? animated.step : p.step) === index);
  const tileLabel = (index: number) => {
    const tile = board[index];
    if (tile.kind === 'start') return '第 0 格，起点，直接掷骰';
    const endpoint = index === 48 ? '终点挑战，' : '';
    if (tile.kind === 'blank') return `第 ${index} 格，空白格，直接换下一位`;
    if (tile.kind === 'drink') return `第 ${index} 格，喝酒格`;
    return `第 ${index} 格，${endpoint}${TILE_NAMES[tile.kind]}，L${tile.level}`;
  };
  return (
    <div className="board-area">
      <div className="board-grid" aria-label="49 格螺旋棋盘">
        {cells.map((index) => {
          const players = occupants(index);
          const tile = board[index];
          const kind = index === 48 ? 'finish' : tile.kind;
          const level = tile.kind === 'interaction' || tile.kind === 'penalty' ? tile.level : undefined;
          const Icon = tileIcons[kind];
          return (
            <button
              type="button"
              key={index}
              className={`tile ${kind} ${players.length ? 'occupied' : ''} ${players.some((p) => p.id === turnId) ? 'turn-tile' : ''}`}
              data-level={level}
              aria-label={[tileLabel(index), ...players.map((p) => p.name)].join('，')}
              aria-pressed={shown === index}
              onClick={() => setShown(shown === index ? null : index)}
            >
              <small>{index === 0 ? '起点' : index === 48 ? '终点' : index}</small>
              {level && <b className="tile-level">L{level}</b>}
              <Icon className="tile-kind-icon" aria-hidden="true" />
              {players.length > 0 && (
                <span className="pieces" aria-hidden="true">
                  {players.map((p) => (
                    <Avatar key={p.id} value={p.avatar} color={p.color} size={players.length > 1 ? 17 : 23} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {shown !== null && (
        <div className="tile-detail">
          <span>
            {tileLabel(shown)}
            {occupants(shown)
              .map((p) => ` · ${p.name}`)
              .join('')}
          </span>
          <button onClick={() => setShown(null)}>收起</button>
        </div>
      )}
      <div className="board-legend">
        <div className="legend-row" role="group" aria-label="格子等级">
          {LEVELS.filter(level => board.some(t => (t.kind === 'interaction' || t.kind === 'penalty') && t.level === level)).map(level => (
            <span key={level} data-level={level}><i aria-hidden="true" />L{level}</span>
          ))}
        </div>
        <div className="legend-row" role="group" aria-label="格子类型">
          {legendKinds.filter(kind => board.some(t => t.kind === kind)).map(kind => {
            const Icon = tileIcons[kind];
            return <span key={kind} data-tile-kind={kind}><Icon aria-hidden="true" />{TILE_NAMES[kind]}</span>;
          })}
        </div>
      </div>
    </div>
  );
}
