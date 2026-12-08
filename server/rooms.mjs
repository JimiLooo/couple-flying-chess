import { randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { PLAYABLE_THEMES } from '../src/data/defaultThemes.ts';
import { advance, createGame, publicGame } from '../src/game/engine.ts';
import {
  AVATARS,
  COLORS,
  isRecord,
  validateDeck,
  validateIdentity,
} from '../src/game/profile.ts';

import { DEFAULT_RULES, taskGroups } from '../src/game/rules.ts';
import { DEFAULT_SEAT_NAMES, SEAT_COUNT } from '../src/game/trio.ts';

const DEFAULT_ROOM_DECK = validateDeck(PLAYABLE_THEMES[0]);
const GRACE_MS = 60_000;
const RECENT_REQUESTS = 128;
const codePattern = /^[0-9]{6}$/;

function validToken(input, expected) {
  return (
    typeof input === 'string' &&
    /^[A-Za-z0-9_-]{43}$/.test(input) &&
    timingSafeEqual(Buffer.from(input), Buffer.from(expected))
  );
}

function holdsSeat(seat) {
  return seat.peer !== null || seat.graceUntil !== null;
}

function nextOnlineHost(room) {
  const seats = room.seats;
  const previous = seats.findIndex((seat) => seat.id === room.hostId);
  for (let offset = 1; offset <= seats.length; offset++) {
    const candidate = seats[(previous + offset) % seats.length];
    if (candidate.peer) return candidate.id;
  }
  return null;
}

function paused(room) {
  return room.game !== null && room.seats.some((seat) => !seat.peer);
}

function state(room) {
  return {
    type: 'state',
    room: {
      code: room.code,
      hostId: room.hostId,
      version: room.version,
      game: room.game ? publicGame(room.game) : null,
      rules: room.rules,
      paused: paused(room),
      deck: {
        id: room.deck.id,
        name: room.deck.name,
        cardCount: room.deck.tasks.length,
        groups: taskGroups(room.deck.tasks),
      },
      seats: room.seats.map((seat) => ({
        id: seat.id,
        name: seat.profile.name,
        avatar: seat.profile.avatar,
        gender: seat.profile.gender,
        color: seat.color,
        online: Boolean(seat.peer),
      })),
    },
  };
}

function broadcast(room, { sender, requestId, profileOnly = false } = {}) {
  room.version++;
  // Cosmetic edits can arrive together. Roster changes and game actions still invalidate Start.
  if (!profileOnly) room.actionVersion = room.version;
  const packet = state(room);
  for (const { peer } of room.seats) {
    peer?.send(peer === sender ? { ...packet, requestId } : packet);
  }
}

function applyCommand(room, seat, message, random) {
  switch (message.op) {
    case 'profile': {
      if (room.game) throw new Error('只能在等候室修改玩家资料');
      const target = room.seats.find((s) => s.id === message.seatId);
      if (!target) throw new Error('该玩家已离开房间');
      if (seat !== target && seat.id !== room.hostId) throw new Error('只有房主可以修改其他玩家的资料');
      const patch = message.profile;
      if (!isRecord(patch) || !Object.keys(patch).length ||
          Object.keys(patch).some((key) => key !== 'name' && key !== 'avatar'))
        throw new Error('仅可修改昵称和头像');
      const profile = validateIdentity({ ...target.profile, ...patch });
      if (isDeepStrictEqual(profile, target.profile)) return false;
      target.profile = profile;
      break;
    }
    case 'start':
    case 'again': {
      if (seat.id !== room.hostId) throw new Error('只有房主可以开局');
      if (message.op === 'start' ? room.game !== null : room.game?.phase !== 'won')
        throw new Error('当前不能开局');
      if (room.seats.length !== SEAT_COUNT || !room.seats.every((s) => s.peer))
        throw new Error('需要三位玩家全部在线');
      if (message.op === 'again') {
        room.game = null;
      } else {
        const deck = message.deck === undefined ? DEFAULT_ROOM_DECK : validateDeck(message.deck);
        if (deck.id !== DEFAULT_ROOM_DECK.id) throw new Error('请选择本局的默认题库');
        room.game = createGame(room.seats, deck, random, room.rules);
        room.deck = deck;
      }
      break;
    }
    case 'play': {
      if (!room.game) throw new Error('游戏尚未开始');
      if (paused(room)) throw new Error('对局已暂停，等待三位玩家全部在线');
      // The engine validates the phase, current actor, target and response. The socket supplies the actor ID.
      room.game = advance(room.game, seat.id, message.action, room.deck, random);
      break;
    }
    default:
      throw new Error('未知的房间指令');
  }
  return true;
}

export class RoomAuthority {
  #rooms = new Map();
  #bindings = new WeakMap();

  constructor({
    now = Date.now,
    random = Math.random,
    drawCode = () => randomInt(1_000_000),
    maxRooms = 128,
  } = {}) {
    this.now = now;
    this.random = random;
    this.drawCode = drawCode;
    this.maxRooms = maxRooms;
  }

  #freshRoom() {
    if (this.#rooms.size >= this.maxRooms) this.sweep();
    if (this.#rooms.size >= this.maxRooms) throw new Error('房间数量已达上限，请稍后再试');
    for (let i = 0; i < 32; i++) {
      const code = String(this.drawCode()).padStart(6, '0');
      if (this.#rooms.has(code)) continue;
      const room = {
        code,
        hostId: null,
        version: 0,
        actionVersion: 0,
        seats: [],
        game: null,
        deck: DEFAULT_ROOM_DECK,
        rules: { ...DEFAULT_RULES },
      };
      this.#rooms.set(code, room);
      return room;
    }
    throw new Error('房间号分配繁忙，请重试');
  }

  #lookup(code) {
    if (typeof code !== 'string' || !codePattern.test(code)) return;
    const room = this.#rooms.get(code);
    if (room) this.#expire(room, this.now());
    return this.#rooms.get(code);
  }

  #settleRoster(room) {
    if (!room.seats.some(holdsSeat)) {
      this.#rooms.delete(room.code);
      return;
    }
    if (!room.seats.some((s) => s.id === room.hostId && holdsSeat(s)))
      room.hostId = nextOnlineHost(room);
    room.seats = room.seats.filter(holdsSeat);
    for (const s of room.seats) s.profile.gender = s.id === room.hostId ? 'male' : 'female';
    broadcast(room);
  }

  #expire(room, now) {
    // A live trio keeps its exact turn, roles and pending card while anyone is still there.
    if (room.game) {
      if (room.seats.every((s) => !s.peer && s.graceUntil <= now)) this.#rooms.delete(room.code);
      return;
    }
    let changed = false;
    for (const seat of room.seats) {
      if (seat.graceUntil !== null && seat.graceUntil <= now) {
        seat.graceUntil = null;
        changed = true;
      }
    }
    if (changed) this.#settleRoster(room);
  }

  sweep() {
    const now = this.now();
    for (const room of this.#rooms.values()) this.#expire(room, now);
  }

  #attach(peer, room, seat) {
    const welcome = {
      type: 'welcome',
      session: { code: room.code, id: seat.id, token: seat.token },
    };
    if (seat.peer === peer) {
      peer.send(welcome);
      peer.send(state(room));
      return;
    }
    if (seat.peer) {
      this.#bindings.delete(seat.peer);
      seat.peer.send({ type: 'left' });
    }
    seat.peer = peer;
    seat.graceUntil = null;
    this.#bindings.set(peer, { room, seat });
    peer.send(welcome);
    this.#settleRoster(room);
  }

  disconnect(peer) {
    const binding = this.#bindings.get(peer);
    if (!binding) return;
    const { room, seat } = binding;
    this.#bindings.delete(peer);
    const now = this.now();
    this.#expire(room, now);
    seat.peer = null;
    seat.graceUntil = now + GRACE_MS;
    broadcast(room);
  }

  reject(peer, message, fatal = false, requestId) {
    peer.send({
      type: 'error', message, ...(fatal && { fatal: true }),
      ...(typeof requestId === 'string' && requestId.length <= 128 && { requestId }),
    });
    const binding = this.#bindings.get(peer);
    if (binding) peer.send(state(binding.room));
  }

  receive(peer, message) {
    try {
      if (!message || typeof message !== 'object' || Array.isArray(message))
        throw new Error('无效的房间消息');
      const binding = this.#bindings.get(peer);
      if (binding) this.#expire(binding.room, this.now());
      switch (message.type) {
        case 'create':
        case 'join': {
          if (binding) throw new Error('请先离开当前房间');
          const room = message.type === 'create' ? this.#freshRoom() : this.#lookup(message.code);
          if (!room) throw new Error('房间不存在或已失效');
          if (room.game) throw new Error('游戏已开始，不能加入新座位');
          if (room.seats.length >= SEAT_COUNT) throw new Error('房间已满');
          const slot = COLORS.findIndex((color) => room.seats.every((s) => s.color !== color));
          const seat = {
            id: randomUUID(),
            token: randomBytes(32).toString('base64url'),
            profile: { name: DEFAULT_SEAT_NAMES[slot], avatar: AVATARS[slot], gender: 'female' },
            color: COLORS[slot],
            peer: null,
            graceUntil: null,
            requests: new Set(),
          };
          room.seats.push(seat);
          this.#attach(peer, room, seat);
          break;
        }
        case 'resume': {
          const room = this.#lookup(message.code);
          const seat = room?.seats.find((s) => s.id === message.id);
          if (
            !seat ||
            !validToken(message.token, seat.token) ||
            (binding && binding.seat !== seat)
          ) {
            throw new Error('座位凭证无效或房间已失效');
          }
          this.#attach(peer, room, seat);
          break;
        }
        case 'leave': {
          if (binding) {
            this.#bindings.delete(peer);
            const { room, seat } = binding;
            seat.peer = null;
            seat.graceUntil = null;
            room.game = null;
            this.#settleRoster(room);
          }
          peer.send({ type: 'left' });
          break;
        }
        case 'command': {
          if (!binding) throw new Error('请先加入房间');
          const { room, seat } = binding;
          const { requestId, version } = message;
          if (
            typeof requestId !== 'string' ||
            !requestId.trim() ||
            requestId.length > 128 ||
            !Number.isSafeInteger(version)
          ) {
            throw new Error('无效的请求编号或版本');
          }
          if (seat.requests.has(requestId)) {
            peer.send({ ...state(room), requestId });
            break;
          }
          const minimumVersion = message.op === 'profile' ? 1 : room.actionVersion;
          if (version < minimumVersion || version > room.version) throw new Error('房间状态已更新，请重试');
          const changed = applyCommand(room, seat, message, this.random);
          seat.requests.add(requestId);
          if (seat.requests.size > RECENT_REQUESTS)
            seat.requests.delete(seat.requests.values().next().value);
          if (changed) broadcast(room, { sender: peer, requestId, profileOnly: message.op === 'profile' });
          else peer.send({ ...state(room), requestId });
          break;
        }
        default:
          throw new Error('未知的房间消息');
      }
    } catch (error) {
      this.reject(peer, error.message, message?.type === 'resume', message?.requestId);
    }
  }
}
