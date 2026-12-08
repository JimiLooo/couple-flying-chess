import { useEffect, useState, useSyncExternalStore } from 'react';
import type { GameState, GameAction } from '../game/engine';
import type { TableRules, DeckGroup } from '../game/rules';
import type { PlayerIdentity, TaskDeck } from '../game/profile';

export interface Seat extends PlayerIdentity {
  id: string;
  color: string;
  online: boolean;
}
export interface Room {
  code: string;
  hostId: string | null;
  version: number;
  seats: Seat[];
  deck: Pick<TaskDeck, 'id' | 'name'> & { cardCount: number; groups: DeckGroup[] };
  game: GameState | null;
  rules: TableRules;
  paused: boolean;
}
type RoomEntry = { type: 'create' } | { type: 'join'; code: string };
type ProfilePatch = Partial<Pick<PlayerIdentity, 'name' | 'avatar'>>;
export type RoomCommand =
  | { op: 'profile'; seatId: string; profile: ProfilePatch }
  | { op: 'start'; deck?: TaskDeck }
  | { op: 'again' }
  | { op: 'play'; action: GameAction };

interface Session {
  code: string;
  id: string;
  token: string;
}
interface Connection {
  room: Room | null;
  session: Session | null;
  status: 'idle' | 'connecting' | 'online' | 'retrying';
  busy: boolean;
  error: string;
}
const KEY = 'couples-ludo:seat';
export function inviteCode() {
  return new URLSearchParams(location.search).get('room') || '';
}
function readSession(): Session | null {
  try {
    const session = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    return session &&
      /^\d{6}$/.test(session.code) &&
      typeof session.id === 'string' &&
      typeof session.token === 'string' &&
      (!inviteCode() || inviteCode() === session.code)
      ? session
      : null;
  } catch {
    return null;
  }
}
function remember(session: Session | null) {
  try {
    if (session) sessionStorage.setItem(KEY, JSON.stringify(session));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* use in-memory credentials for this tab */
  }
}
const empty: Connection = { room: null, session: null, status: 'idle', busy: false, error: '' };

class RoomClient {
  private socket: WebSocket | null = null;
  private retry?: ReturnType<typeof setTimeout>;
  private state: Connection = empty;
  private listeners = new Set<() => void>();
  private retries = 0;
  private serial = 0;
  private pendingAction?: string;
  private profileTimer?: ReturnType<typeof setTimeout>;
  private profileEdits = new Map<string, ProfilePatch>();
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.state;
  private set(patch: Partial<Connection>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }
  mount() {
    const session = readSession();
    if (session) {
      this.set({ session });
      this.connect({ type: 'resume', ...session });
    }
    window.addEventListener('pagehide', this.flushProfiles);
    return () => {
      window.removeEventListener('pagehide', this.flushProfiles);
      this.clearProfileEdits();
      this.stop();
    };
  }
  private stop() {
    this.pendingAction = undefined;
    clearTimeout(this.retry);
    const previous = this.socket;
    this.socket = null;
    // A StrictMode remount can retire a socket before its opening handshake.
    if (previous?.readyState === WebSocket.CONNECTING)
      previous.addEventListener('open', () => previous.close(), { once: true });
    else previous?.close();
  }
  private connect(hello: object) {
    this.stop();
    this.set({ status: this.state.session ? 'retrying' : 'connecting', busy: true, error: '' });
    const socket = new WebSocket(
      `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
    );
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket === socket) socket.send(JSON.stringify(hello));
    };
    socket.onmessage = (event) => {
      if (this.socket !== socket) return;
      const msg = JSON.parse(event.data);
      if (msg.requestId === this.pendingAction) this.pendingAction = undefined;
      if (msg.type === 'welcome') {
        const session: Session = msg.session;
        remember(session);
        const url = new URL(location.href);
        url.searchParams.set('room', session.code);
        history.replaceState(null, '', url);
        this.retries = 0;
        this.set({ session, status: 'online' });
      } else if (msg.type === 'state') {
        this.retries = 0;
        this.set({ room: msg.room, busy: !!this.pendingAction, status: 'online' });
        if (!this.profileTimer && this.profileEdits.size) this.flushProfiles();
      } else if (msg.type === 'error') {
        if (msg.fatal || !this.state.session) {
          this.clearProfileEdits();
          this.stop();
          remember(null);
          this.set({ ...empty, error: msg.message });
        } else this.set({ error: msg.message, busy: !!this.pendingAction });
      } else if (msg.type === 'left') this.reset();
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      const session = this.state.session;
      if (!session) {
        this.set({ ...empty, error: '连接未建立，请检查房间服务后重试。' });
        return;
      }
      this.set({ status: 'retrying', busy: true, error: '' });
      this.retry = setTimeout(
        () => this.connect({ type: 'resume', ...session }),
        Math.min(5000, 400 * 2 ** Math.min(this.retries++, 4))
      );
    };
  }
  enter(hello: RoomEntry) {
    this.clearProfileEdits();
    this.retries = 0;
    this.set({ ...empty });
    this.connect(hello);
  }
  private write(socket: WebSocket, version: number, command: RoomCommand) {
    const requestId = `${Date.now().toString(36)}-${++this.serial}-${Math.random().toString(36).slice(2, 8)}`;
    socket.send(JSON.stringify({ type: 'command', ...command, version, requestId }));
    return requestId;
  }
  private clearProfileEdits() {
    clearTimeout(this.profileTimer);
    this.profileTimer = undefined;
    this.profileEdits.clear();
  }
  flushProfiles = () => {
    clearTimeout(this.profileTimer);
    this.profileTimer = undefined;
    const { room, session, status } = this.state;
    const socket = this.socket;
    if (!room || !session || status !== 'online' || socket?.readyState !== WebSocket.OPEN) return;
    for (const [seatId, profile] of this.profileEdits) {
      if (!room.game && (session.id === room.hostId || session.id === seatId) && room.seats.some((s) => s.id === seatId)) {
        this.write(socket, room.version, { op: 'profile', seatId, profile });
      }
    }
    this.profileEdits.clear();
  };
  send(command: RoomCommand) {
    const { room, busy } = this.state;
    if (!room) return;
    if (command.op === 'profile') {
      this.profileEdits.set(command.seatId, { ...this.profileEdits.get(command.seatId), ...command.profile });
      clearTimeout(this.profileTimer);
      if (command.profile.avatar !== undefined) this.flushProfiles();
      else this.profileTimer = setTimeout(this.flushProfiles, 300);
      return;
    }
    const socket = this.socket;
    if (busy || socket?.readyState !== WebSocket.OPEN) return;
    if (command.op === 'start') this.flushProfiles();
    this.pendingAction = this.write(socket, room.version, command);
    this.set({ busy: true, error: '' });
  }
  private reset() {
    this.clearProfileEdits();
    this.stop();
    remember(null);
    this.set({ ...empty });
  }
  leave() {
    if (this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify({ type: 'leave' }));
    this.reset();
  }
  clearError() {
    this.set({ error: '' });
  }
}
export function useRoom() {
  const [client] = useState(() => new RoomClient());
  useEffect(() => client.mount(), [client]);
  return { client, ...useSyncExternalStore(client.subscribe, client.snapshot) };
}
