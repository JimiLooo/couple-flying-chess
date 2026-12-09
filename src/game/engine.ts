import { spreadTaskKinds } from './boardPattern.ts';
import type { Task, ThemeLevel } from '../types/index.ts';
import { drawCard, drawLevelCard, type Selection } from './draw.ts';
import { validateIdentity, type PlayerIdentity, type TaskDeck } from './profile.ts';
import {
  DEFAULT_RULES,
  layoutOf,
  sampleLayout,
  NO_PLAYABLE_TASKS,
  planBoard,
  readRules,
  type BoardTile,
  type TableRules,
} from './rules.ts';
import { authoredPartners } from './originalTrio.ts';
import { resolveTask } from './tasks.ts';
import { lineupIssue } from './trio.ts';

export interface Entry {
  id: string;
  color: string;
  profile: PlayerIdentity;
}
export interface Piece extends PlayerIdentity {
  id: string;
  color: string;
  step: number;
  /** On the board after a takeoff but still standing on the start square until the extra roll moves it. */
  airborne?: true;
  /** Legacy saves only: one miss now readies the piece, so new games write startReady instead. */
  startMisses?: number;
  startReady?: true;
}
export type Forfeit = 'retreat' | 'drink';
export type GameAction =
  | { type: 'roll' }
  | { type: 'start' }
  | { type: 'ready' }
  | { type: 'forfeit'; penalty: Forfeit }
  | { type: 'target'; id: string }
  | { type: 'respond'; accept: boolean };

export interface Pending extends Task {
  deckName: string;
  participantIds: string[];
  declined?: true;
}
export interface GameState {
  players: Piece[];
  rules: TableRules;
  board: BoardTile[];
  turnId: string;
  turnNumber: number;
  phase: 'roll' | 'target' | 'task' | 'finish' | 'drink' | 'empty' | 'won';
  candidates: string[];
  targetText?: string;
  targetLevel?: ThemeLevel;
  pending: Pending | null;
  winnerId: string | null;
  lastForfeit: { playerId: string; penalty: Forfeit; step: number; drinkLevel?: ThemeLevel } | null;
  lastMove: {
    turnNumber: number;
    playerId: string;
    from: number;
    roll: number;
    path: number[];
    start?: true;
  } | null;
}
// Only the authority and local save keep the draw history and unrendered card.
export interface Game extends GameState {
  fixedBoard?: true;
  drawnTexts: string[];
  selection: Selection | null;
}
export function publicGame({
  players,
  rules,
  board,
  turnId,
  turnNumber,
  phase,
  candidates,
  pending,
  winnerId,
  lastMove,
  lastForfeit,
  selection,
}: Game): GameState {
  return {
    players,
    rules,
    board,
    turnId,
    turnNumber,
    phase,
    candidates,
    ...(phase === 'target' && selection ? { targetLevel: selection.task.level } : {}),
    ...(phase === 'target' && selection?.task.target === 'choose'
      ? { targetText: resolveTask(selection.task, players, [turnId]) } : {}),
    pending,
    winnerId,
    lastMove,
    lastForfeit,
  };
}

export function createGame(
  entries: Entry[],
  deck: TaskDeck,
  random = Math.random,
  tableRules: TableRules = DEFAULT_RULES
): Game {
  const issue = lineupIssue(entries.map((e) => e.profile));
  if (issue) throw new Error(issue);
  if (new Set(entries.map((e) => e.id)).size !== entries.length) throw new Error('座位不能重复');
  const rules = readRules(tableRules);
  if (!rules) throw new Error('无效的玩法设置');
  const players = entries.map(({ id, color, profile }) => ({
    id,
    color,
    ...validateIdentity(profile),
    step: 0,
  }));
  const first = players[Math.floor(random() * players.length)];
  const board = planBoard(deck.tasks, rules, first.gender, sampleLayout(rules.drink, random));
  if (!board) throw new Error(NO_PLAYABLE_TASKS);
  spreadTaskKinds(board, random);
  return {
    players,
    rules,
    board,
    fixedBoard: true,
    turnId: first.id,
    turnNumber: 1,
    phase: 'roll',
    candidates: [],
    pending: null,
    winnerId: null,
    lastMove: null,
    lastForfeit: null,
    drawnTexts: [],
    selection: null,
  };
}
export function movementPath(from: number, roll: number): number[] {
  return Array.from({ length: roll }, (_, i) => 48 - Math.abs(48 - (from + i + 1)));
}
function nextTurn(game: Game, deck: TaskDeck, random: () => number): Game {
  const index = game.players.findIndex((p) => p.id === game.turnId);
  const next = game.players[(index + 1) % game.players.length];
  const advanced: Game = {
    ...game,
    board: game.fixedBoard ? game.board : planBoard(deck.tasks, game.rules, next.gender, layoutOf(game.board))!,
    turnId: next.id,
    turnNumber: game.turnNumber + 1,
    phase: 'roll',
    selection: null,
    pending: null,
    candidates: [],
  };
  // A ready piece (six or manual departure) enters the board as soon as its turn begins.
  return next.startReady ? startPiece(advanced, deck, next.id, random) : advanced;
}
/** Takeoff: the piece joins the board on the start square without moving, and the same turn rolls again. */
function takeoff(game: Game, actorId: string): Game {
  return {
    ...game,
    players: game.players.map((p) => p.id === actorId
      ? (() => {
          const next: Piece = { ...p, airborne: true };
          delete next.startMisses;
          delete next.startReady;
          return next;
        })()
      : p),
    lastMove: { turnNumber: game.turnNumber, playerId: actorId, from: 0, roll: 0, path: [], start: true },
    lastForfeit: null,
    phase: 'roll',
    selection: null,
    pending: null,
    candidates: [],
  };
}
function startPiece(game: Game, deck: TaskDeck, actorId: string, random: () => number): Game {
  const moved: Game = {
    ...game,
    players: game.players.map((p) => p.id === actorId
      ? (() => {
          const next = { ...p, step: 1 };
          delete next.airborne;
          delete next.startMisses;
          delete next.startReady;
          return next;
        })()
      : p),
    lastMove: {
      turnNumber: game.turnNumber,
      playerId: actorId,
      from: 0,
      roll: 0,
      path: [1],
      start: true,
    },
    lastForfeit: null,
  };
  return dealLanding(moved, deck, random);
}
export function withParticipants(game: Game, participantIds: string[]): Game {
  const { task, deckName } = game.selection!;
  const actor = game.players.find((p) => p.id === game.turnId)!;
  const step = actor.step;
  return {
    ...game,
    phase: step === 48 ? 'finish' : 'task',
    candidates: [],
    pending: {
      ...task,
      deckName,
      participantIds,
      text: resolveTask(task, game.players, participantIds),
    },
  };
}
function dealDrawn(game: Game, draw: NonNullable<ReturnType<typeof drawCard>>, random: () => number): Game {
  const actorIndex = game.players.findIndex((p) => p.id === game.turnId);
  const actor = game.players[actorIndex];
  const dealt: Game = { ...game, ...draw, pending: null, candidates: [] };
  const count = draw.selection.task.participants;
  if (count === 1) return withParticipants(dealt, [actor.id]);
  const others = [1, 2].map((i) => game.players[(actorIndex + i) % game.players.length]);
  const mode = draw.selection.task.target;
  if (mode) {
    const partners = authoredPartners(mode, actor, others[0], others[1], random);
    if (mode === 'choose') return { ...dealt, phase: 'target', candidates: partners };
    return withParticipants(dealt, [actor.id, ...partners]);
  }
  const occupants = others.filter((p) => p.step === actor.step);
  const candidates = (occupants.length ? occupants : others).map((p) => p.id);
  const partner = candidates[0];
  if (count === 3)
    return withParticipants(dealt, [actor.id, partner, others.find((p) => p.id !== partner)!.id]);
  if (actor.step === 48 || candidates.length === 1)
    return withParticipants(dealt, [actor.id, partner]);
  return { ...dealt, phase: 'target', candidates };
}
export function dealLanding(
  game: Game,
  deck: TaskDeck,
  random: () => number,
): Game {
  const actor = game.players.find((p) => p.id === game.turnId)!;
  const tile = game.board[actor.step];
  if (tile.kind === 'start') throw new Error('起点直接掷骰');
  if (tile.kind === 'blank') return nextTurn(game, deck, random);
  if (tile.kind === 'drink') return { ...game, phase: 'drink', candidates: [], pending: null, selection: null };
  const draw = drawCard(deck, tile, actor.gender, game.rules, game.drawnTexts, random);
  if (!draw) return { ...game, phase: 'empty', candidates: [], pending: null, selection: null };
  return dealDrawn(game, draw, random);
}
/** A missed start costs one L1 card plus a sip; the card joins the shared draw history. */
function dealStartPenalty(game: Game, deck: TaskDeck, random: () => number): Game {
  const actor = game.players.find((p) => p.id === game.turnId)!;
  const draw = drawLevelCard(deck, 1, actor.gender, game.rules, game.drawnTexts, random);
  if (!draw) return { ...game, phase: 'empty', candidates: [], pending: null, selection: null };
  return dealDrawn(game, draw, random);
}

/** A bounce can land behind the previous square. Undo the actual roll, not the die value. */
export function retreatStep(game: GameState): number {
  const move = game.lastMove;
  if (move?.turnNumber === game.turnNumber && move.playerId === game.turnId) return move.from;
  return game.players.find((p) => p.id === game.turnId)!.step;
}

function finishCard(game: Game, deck: TaskDeck, random: () => number, penalty?: Forfeit): Game {
  const actor = game.players.find((p) => p.id === game.turnId)!;
  const step = penalty === 'retreat' ? retreatStep(game) : actor.step;
  const drinkLevel = penalty === 'drink' ? game.pending?.level ?? game.selection?.task.level : undefined;
  const settled: Game = {
    ...game, selection: null, pending: null, candidates: [],
    players: step === actor.step ? game.players : game.players.map((p) => p.id === actor.id ? { ...p, step } : p),
    lastForfeit: penalty ? {
      playerId: actor.id,
      penalty,
      step,
      ...(drinkLevel !== undefined ? { drinkLevel } : {}),
    } : null,
  };
  if (step === 48) return { ...settled, phase: 'won', winnerId: actor.id };
  return nextTurn(settled, deck, random);
}

function respond(game: Game, actorId: string, action: GameAction, deck: TaskDeck, random: () => number): Game {
  const card = game.pending!;
  if (!card.participantIds.includes(actorId)) throw new Error('请由本张卡的参与者操作');
  if (card.declined) throw new Error('任务已放弃，请选择回退或喝酒结算');
  if (action.type === 'respond' && action.accept === false) {
    if (card.level === 5) throw new Error('L5任务不能拒绝');
    return { ...game, pending: { ...card, declined: true } };
  }
  if (action.type !== 'respond' || action.accept !== true) throw new Error('当前步骤不能执行此操作');
  if (actorId !== game.turnId) throw new Error('请由本回合玩家完成任务');
  return finishCard(game, deck, random);
}
export function advance(
  game: Game,
  actorId: string,
  action: GameAction,
  deck: TaskDeck,
  random = Math.random
): Game {
  if (!action || typeof action !== 'object') throw new Error('无效的操作');
  if (game.phase === 'drink' || game.phase === 'empty') {
    if (actorId !== game.turnId) throw new Error('请等待自己的回合');
    if (game.phase === 'drink' && action.type === 'forfeit') throw new Error('喝酒位不能拒绝');
    if (action.type === 'respond' && action.accept === true) {
      const missedStart =
        game.lastMove?.start === true && game.players.find((p) => p.id === actorId)?.step === 0;
      if (missedStart && game.phase === 'drink') return dealStartPenalty(game, deck, random);
      if (missedStart && game.phase === 'empty') return nextTurn(game, deck, random);
      return finishCard(game, deck, random);
    }
    throw new Error('请先结算当前落点');
  }
  if (action.type === 'forfeit' && (game.pending || game.phase === 'target')) {
    if (actorId !== game.turnId) throw new Error('请由本回合玩家选择放弃后的结算方式');
    const taskLevel = game.pending?.level ?? game.selection?.task.level;
    if (taskLevel === 5) throw new Error('L5任务不能拒绝');
    if (action.penalty !== 'retreat' && action.penalty !== 'drink') throw new Error('请选择回退或喝酒结算');
    return finishCard(game, deck, random, action.penalty);
  }
  if (action.type === 'ready' && (game.pending || game.phase === 'target')) {
    // Leaving start straight from the penalty card: drop the card and take off now.
    const actor = game.players.find((p) => p.id === actorId);
    if (actorId !== game.turnId || actor?.step !== 0) throw new Error('当前不能直接出发');
    return takeoff(game, actorId);
  }
  if (game.pending) return respond(game, actorId, action, deck, random);
  if (actorId !== game.turnId) throw new Error('请等待自己的回合');
  if (game.phase === 'target' && action.type === 'target' && game.candidates.includes(action.id))
    return withParticipants(game, [actorId, action.id]);
  if (game.phase !== 'roll') throw new Error('当前步骤不能执行此操作');
  const actor = game.players.find((p) => p.id === actorId)!;
  if (action.type === 'ready') {
    // Direct departure from the roll screen: take off now and roll again.
    if (actor.step !== 0 || (!actor.startReady && (actor.startMisses ?? 0) < 1))
      throw new Error('当前不能直接出发');
    return takeoff(game, actorId);
  }
  if (action.type === 'start') {
    if (actor.step !== 0 || !actor.startReady)
      throw new Error('需要先摇到 6 或直接出发');
    return startPiece(game, deck, actorId, random);
  }
  if (action.type !== 'roll') throw new Error('当前步骤不能执行此操作');
  if (actor.step === 0 && actor.startReady) throw new Error('请先点击出发离开起点');
  const roll = 1 + Math.floor(random() * 6);
  if (actor.step === 0 && !actor.airborne) {
    // A six takes the piece off at once; a miss costs one L1 card and stays at start.
    if (roll === 6) return takeoff(game, actorId);
    const missed: Game = {
      ...game,
      players: game.players.map((p) => p.id === actorId
        ? (() => {
            const next: Piece = { ...p, startMisses: Math.min(3, (p.startMisses ?? 0) + 1) };
            delete next.startReady;
            return next;
          })()
        : p),
      lastMove: { turnNumber: game.turnNumber, playerId: actorId, from: 0, roll, path: [], start: true },
      lastForfeit: null,
    };
    return dealStartPenalty(missed, deck, random);
  }
  const path = movementPath(actor.step, roll);
  const step = path[path.length - 1];
  const moved: Game = {
    ...game,
    players: game.players.map((p) => {
      if (p.id !== actorId) return p;
      const next: Piece = { ...p, step };
      delete next.airborne;
      return next;
    }),
    lastMove: { turnNumber: game.turnNumber, playerId: actorId, from: actor.step, roll, path },
  };
  moved.lastForfeit = null;
  return dealLanding(moved, deck, random);
}
