import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once, on } from 'node:events';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { createRoomServer } from '../server/index.mjs';
import { PLAYABLE_THEMES } from '../src/data/defaultThemes.ts';
import { AVATARS } from '../src/game/profile.ts';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const roll = { type: 'roll' };
const duo = (text) => ({ text, kind: 'interaction', level: 1, participants: 2 });
const roomDeck = { id: 'friends', name: '好友局', tasks: ['房间任务 A', '房间任务 B'].map(duo) };

async function fixture(t, { listenHost = '127.0.0.1', ...options } = {}) {
  let now = 0;
  const app = await createRoomServer({
    distDir: publicDir,
    now: () => now,
    random: () => 0.1,
    ...options,
  });
  t.after(() => app.close());
  const { port } = await app.listen(0, listenHost);
  const origin = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  async function connect(wsOptions = {}) {
    const ws = new WebSocket(wsUrl, { origin, ...wsOptions });
    const messages = on(ws, 'message', {
      close: ['close'],
      signal: AbortSignal.any([t.signal, AbortSignal.timeout(12_000)]),
    });
    await once(ws, 'open');
    async function next(type, match = () => true) {
      for (;;) {
        const { value, done } = await messages.next();
        assert.ok(!done, `socket closed waiting for ${type}`);
        const packet = JSON.parse(value[0]);
        if (packet.type === type && match(packet)) return packet;
        if (packet.type === 'error') assert.fail(`unexpected room error: ${packet.message}`);
      }
    }
    return {
      ws,
      next,
      send: (packet) => ws.send(JSON.stringify(packet)),
      state: async (match = () => true) => (await next('state', ({ room }) => match(room))).room,
    };
  }
  return {
    app,
    origin,
    wsUrl,
    connect,
    elapse(ms) {
      now += ms;
    },
    sweep() {
      app.sweep();
    },
  };
}

async function enter(f, message, wsOptions) {
  const peer = await f.connect(wsOptions);
  peer.send(message);
  peer.session = (await peer.next('welcome')).session;
  const room = await peer.state();
  return { peer, room };
}

async function lobby(f, count) {
  const { peer: host, room: initial } = await enter(f, { type: 'create' });
  const peers = [host];
  let room = initial;
  for (let i = 1; i < count; i++) {
    const joined = await enter(f, { type: 'join', code: initial.code });
    peers.push(joined.peer);
    room = joined.room;
  }
  return { peers, host, room };
}

function command(room, op, fields = {}) {
  return { type: 'command', op, version: room.version, requestId: randomUUID(), ...fields };
}
async function apply(peer, room, op, fields) {
  peer.send(command(room, op, fields));
  return peer.state((r) => r.version > room.version);
}
async function refuse(peer, packet, current) {
  peer.send(packet);
  const error = await peer.next('error');
  assert.equal(typeof error.message, 'string');
  assert.ok(error.message.length > 0);
  if (current)
    assert.deepEqual(
      await peer.state(),
      current,
      'a rejected command unlocks the UI with the authoritative state'
    );
  return error;
}
async function start(f, n) {
  const { peers, host, room: initial } = await lobby(f, n);
  const room = await apply(host, initial, 'start');
  assert.equal(room.game.phase, 'roll');
  assert.equal(room.game.pending, null);
  return { peers, host, room };
}
async function leaveStart(peers, room, targetId = room.game.turnId) {
  const byId = new Map(peers.map((peer) => [peer.session.id, peer]));
  let current = room;
  for (let i = 0; i < 40; i++) {
    if (current.game.players.find((player) => player.id === targetId)?.step > 0) return current;
    if (current.game.phase !== 'roll') {
      const actor = byId.get(current.game.turnId);
      const action = current.game.phase === 'target'
        ? { type: 'target', id: current.game.candidates[0] }
        : { type: 'respond', accept: true };
      current = await apply(actor, current, 'play', { action });
      continue;
    }
    const actor = current.game.players.find((player) => player.id === current.game.turnId);
    const peer = byId.get(actor.id);
    const action = actor.startReady
      ? { type: 'start' }
      : (actor.startMisses ?? 0) >= 1 ? { type: 'ready' } : roll;
    current = await apply(peer, current, 'play', { action });
    if (current.game.phase === 'drink')
      current = await apply(peer, current, 'play', { action: { type: 'respond', accept: true } });
  }
  throw new Error(`player ${targetId} did not leave start`);
}
async function disconnect(peer, observer, room) {
  peer.ws.close();
  return observer.state(
    (r) => r.version > room.version && !r.seats.find((s) => s.id === peer.session.id)?.online
  );
}

test('room codes preserve leading zeroes, retry collisions, and cap live rooms', async (t) => {
  const draws = [7, 7, 8];
  const f = await fixture(t, { drawCode: () => draws.shift(), maxRooms: 2 });
  const a = await lobby(f, 1);
  const b = await lobby(f, 1);
  assert.equal(a.room.code, '000007');
  assert.equal(b.room.code, '000008');
  const outsider = await f.connect();
  await refuse(outsider, { type: 'create' });
  await refuse(outsider, { type: 'join', code: 7 });
  a.host.send({ type: 'leave' });
  await a.host.next('left');
  draws.push(7);
  assert.equal((await lobby(f, 1)).room.code, '000007');
});

test('profiles, frames, commands, resume credentials and public snapshots are validated', async (t) => {
  const f = await fixture(t);
  const outsider = await f.connect();
  await refuse(outsider, command({ version: 1 }, 'start'));
  const { host, room } = await lobby(f, 1);
  await refuse(
    host,
    command(room, 'profile', { seatId: host.session.id, profile: { avatar: 'unknown' } }),
    room
  );
  await refuse(host, command(room, 'theme', { deck: { ...roomDeck, tasks: [] } }), room);
  assert.equal(
    (await refuse(outsider, { ...host.session, type: 'resume', token: 'wrong' })).fatal,
    true
  );
  assert.deepEqual(
    Object.keys(room).sort(),
    ['code', 'hostId', 'version', 'seats', 'game', 'paused', 'deck', 'rules'].sort()
  );
  assert.deepEqual(
    Object.keys(room.seats[0]).sort(),
    ['id', 'name', 'avatar', 'gender', 'color', 'online'].sort()
  );
  assert.deepEqual(Object.keys(host.session).sort(), ['code', 'id', 'token']);
  assert.ok(!JSON.stringify(room).includes(host.session.token));
  assert.deepEqual(Object.keys(room.deck).sort(), ['cardCount', 'groups', 'id', 'name']);
  for (const packet of [
    null,
    [],
    { type: 'bogus' },
    command(room, 'ready', { ready: 'yes' }),
    command(room, 'start', { version: null }),
    command(room, 'start', { requestId: '' }),
  ]) {
    await refuse(host, packet, room);
  }
  host.ws.send('{');
  await host.next('error');
  assert.deepEqual(await host.state(), room);
  const joined = await enter(f, { type: 'join', code: room.code });
  assert.notEqual(joined.peer.session.token, host.session.token);
});

test('code-only players have usable identities and the host can edit every seat', async (t) => {
  const f = await fixture(t);
  const { host, peers: [, guest, third], room: initial } = await lobby(f, 3);
  const seatId = guest.session.id;
  assert.deepEqual(initial.seats.map((s) => s.name), ['妙', '丽', '慧']);
  assert.deepEqual(initial.seats.map((s) => s.avatar), AVATARS.slice(0, 3));
  for (const invalid of [
    { seatId: host.session.id, profile: { name: '冒名' } },
    { seatId: third.session.id, profile: { avatar: 'fox' } },
    { seatId, profile: { name: '  ' } },
    { seatId, profile: { gender: 'male' } },
  ]) await refuse(guest, command(initial, 'profile', invalid), initial);
  await refuse(host, command(initial, 'profile', { seatId: 'missing', profile: { name: '小叶' } }), initial);
  const renamed = await apply(host, initial, 'profile', { seatId, profile: { name: ' 小叶 ' } });
  // Both edits use the same initial snapshot and update different fields on the same seat.
  guest.send(command(initial, 'profile', { seatId, profile: { avatar: 'rabbit' } }));
  const updated = await host.state((r) => r.version > renamed.version);
  assert.deepEqual(updated.seats[1], { ...initial.seats[1], name: '小叶', avatar: 'rabbit' });
  assert.deepEqual(await third.state((r) => r.version === updated.version), updated);
  const resumed = await enter(f, { type: 'resume', ...guest.session });
  assert.deepEqual(resumed.room.seats, updated.seats);
});

test('role-based defaults follow an unconfigured host and a guest reusing the creator seat', async (t) => {
  const f = await fixture(t);
  const {
    host,
    peers: [, guest],
    room: initial,
  } = await lobby(f, 3);
  assert.deepEqual(
    initial.seats.map((s) => s.gender),
    ['male', 'female', 'female']
  );
  const creatorColor = initial.seats.find((s) => s.id === host.session.id).color;
  host.send({ type: 'leave' });
  await host.next('left');
  await guest.state((r) => r.hostId === guest.session.id);
  const { peer: newcomer, room } = await enter(f, { type: 'join', code: initial.code });
  const replacement = room.seats.find((s) => s.id === newcomer.session.id);
  assert.equal(replacement.color, creatorColor);
  assert.equal(replacement.gender, 'female');
  assert.equal(room.seats.find((s) => s.id === room.hostId).gender, 'male');
});

test('profile edits followed immediately by Start use the edited seats and fixed table defaults', async (t) => {
  const f = await fixture(t);
  const { host, room } = await lobby(f, 3);
  assert.equal(room.deck.id, PLAYABLE_THEMES[0].id);
  for (const [op, fields] of [['theme', { deck: roomDeck }], ['rules', { rules: { drink: false, maxLevel: 2 } }], ['ready', { ready: true }]])
    await refuse(host, command(room, op, fields), room);
  const photo = 'data:image/jpeg;base64,/9j/YQ==';
  host.send(command(room, 'profile', { seatId: room.seats[1].id, profile: { avatar: photo } }));
  host.send(command(room, 'profile', { seatId: room.seats[2].id, profile: { name: '小雪' } }));
  const startRequest = command(room, 'start');
  host.send(startRequest);
  const reply = await host.next('state', (packet) => packet.room.game);
  assert.equal(reply.requestId, startRequest.requestId, 'only the matching reply completes Start');
  const started = reply.room;
  assert.equal(started.game.players[1].avatar, photo);
  assert.equal(started.game.players[2].name, '小雪');
  assert.deepEqual(started.game.rules, room.rules);
  assert.ok(started.game.board.some((tile) => tile.kind === 'interaction' && tile.level === 5));
});

test('only the host can start with three online seats, and profiles lock during play', async (t) => {
  const f = await fixture(t);
  const { host, room: initial } = await lobby(f, 2);
  await refuse(host, command(initial, 'start'), initial);
  const { peer: third, room: full } = await enter(f, { type: 'join', code: initial.code });
  assert.equal(new Set(full.seats.map((s) => s.color)).size, 3);
  const outsider = await f.connect();
  await refuse(outsider, { type: 'join', code: full.code });
  await refuse(third, command(full, 'start'), full);
  const offline = await disconnect(third, host, full);
  await refuse(host, command(offline, 'start'), offline);
  const back = await enter(f, { type: 'resume', ...third.session });
  await refuse(host, command(offline, 'start'), back.room);
  const started = await apply(host, back.room, 'start');
  assert.deepEqual(started.game.players.map((p) => p.id), full.seats.map((s) => s.id));
  await refuse(outsider, { type: 'join', code: started.code });
  await refuse(host, command(started, 'profile', { seatId: third.session.id, profile: { name: '改名' } }), started);
});

test('version conflicts, request retries, and action permissions use the socket seat', async (t) => {
  const f = await fixture(t, { random: () => 0.45 }); // Takeoff extra rolls land on step 3, a choose-your-partner card.
  const {
    peers: [a, b, c],
    room,
  } = await start(f, 3);
  const pick = await leaveStart([a, b, c], room, a.session.id);
  await refuse(b, command(pick, 'play', { actorId: a.session.id, action: roll }), pick);
  await refuse(a, command(pick, 'play', { action: roll, version: pick.version - 1 }), pick);
  await refuse(a, command(pick, 'again'), pick);
  const move = command(pick, 'play', {
    action: { type: 'target', id: c.session.id },
    game: { winnerId: a.session.id },
  });
  a.send(move);
  const picked = await a.state((r) => r.version > pick.version);
  assert.equal(picked.game.lastMove.from, 0); // the takeoff extra roll moved the piece
  assert.equal(picked.game.lastMove.roll, 3);
  assert.equal(picked.game.phase, 'task');
  assert.equal(picked.game.winnerId, null); // the injected game field is ignored
  a.send(move);
  assert.deepEqual(await a.state(), picked);
  await refuse(b, command(picked, 'play', { action: { type: 'target', id: b.session.id } }), picked);
  const task = picked;
  assert.equal(task.game.pending.deckName, PLAYABLE_THEMES[0].name);
  assert.deepEqual(task.game.pending.participantIds, [a.session.id, c.session.id]);
  for (const peer of [a, b, c]) assert.ok(!JSON.stringify(task).includes(peer.session.token));
  assert.doesNotMatch(JSON.stringify(task), /"tasks"|"token"|"drawnTexts"|"selection"/);
  await refuse(b, command(task, 'play', { action: { type: 'respond', accept: true } }), task);
  await refuse(c, command(task, 'play', { action: { type: 'respond', accept: 1 } }), task);
  const declined = await apply(c, task, 'play', { action: { type: 'respond', accept: false } });
  assert.equal(declined.game.pending.declined, true);
  await refuse(c, command(declined, 'play', { action: { type: 'forfeit', penalty: 'drink' } }), declined);
  const next = await apply(a, declined, 'play', { action: { type: 'forfeit', penalty: 'retreat' } });
  assert.equal(next.game.players.find((p) => p.id === a.session.id).step, 0);
  assert.equal(next.game.turnId, b.session.id);
  assert.equal(next.game.turnNumber, pick.game.turnNumber + 1);
});

test('a missing seat freezes the original turn until it reconnects, even after lobby grace', async (t) => {
  const f = await fixture(t);
  const {
    peers: [a, b],
    room,
  } = await start(f, 3);
  const offline = await disconnect(a, b, room);
  assert.equal(offline.paused, true);
  f.elapse(61_000);
  f.sweep();
  await refuse(b, command(offline, 'play', { action: roll }), offline);
  const { room: resumed } = await enter(f, { type: 'resume', ...a.session });
  assert.equal(resumed.paused, false);
  assert.equal(resumed.hostId, a.session.id);
  assert.deepEqual(resumed.game, room.game);
});

test('disconnecting a bystander freezes both the target picker and the dealt card', async (t) => {
  const f = await fixture(t, { random: () => 0.45 }); // Takeoff extra rolls land on step 3, a choose-your-partner card.
  const {
    peers: [a, b, c],
    room,
  } = await start(f, 3);
  const pick = await leaveStart([a, b, c], room, a.session.id);
  const pausedPick = await disconnect(c, a, pick);
  const target = { type: 'target', id: b.session.id };
  await refuse(a, command(pausedPick, 'play', { action: target }), pausedPick);
  assert.deepEqual(pausedPick.game, pick.game);
  const returned = await enter(f, { type: 'resume', ...c.session });
  const task = await apply(a, returned.room, 'play', { action: target });
  const paused = await disconnect(returned.peer, b, task);
  f.elapse(90_000);
  const response = { type: 'respond', accept: true };
  await refuse(b, command(paused, 'play', { action: response }), paused);
  const back = await enter(f, { type: 'resume', ...c.session });
  assert.deepEqual(task.game, back.room.game);
  assert.equal((await apply(a, back.room, 'play', { action: response })).game.turnNumber, task.game.turnNumber + 1);
});

test('refresh replaces the old socket, explicit leave ends the round and a replacement can join', async (t) => {
  const f = await fixture(t);
  const {
    peers: [a, b, c],
    room,
  } = await start(f, 3);
  const replacement = await enter(f, { type: 'resume', ...a.session });
  await a.next('left');
  await refuse(a, command(replacement.room, 'play', { action: roll }));
  replacement.peer.send({ type: 'leave' });
  await replacement.peer.next('left');
  const waiting = await b.state((r) => !r.game && r.version > room.version);
  assert.equal(waiting.hostId, b.session.id);
  assert.deepEqual(waiting.seats.map((s) => s.id), [b.session.id, c.session.id]);
  assert.equal(waiting.deck.id, room.deck.id);
  assert.equal((await refuse(await f.connect(), { type: 'resume', ...a.session })).fatal, true);
  const { room: joined } = await enter(f, { type: 'join', code: room.code });
  assert.equal((await apply(b, joined, 'start')).game.turnNumber, 1);
});

test('the last disconnect reserves an empty room until its exact expiry and frees capacity', async (t) => {
  const f = await fixture(t, { maxRooms: 1 });
  const {
    peers: [a, b],
    room,
  } = await lobby(f, 2);
  await disconnect(a, b, room);
  const closed = once(b.ws, 'close');
  b.ws.close();
  await closed;
  // Wait for the server close handler, not just the client close event.
  const probe = await f.connect();
  await refuse(probe, { type: 'create' });
  f.elapse(59_999);
  await refuse(probe, { type: 'create' });
  f.elapse(1);
  assert.equal((await refuse(probe, { type: 'resume', ...b.session })).fatal, true);
  probe.send({ type: 'create' });
  await probe.next('welcome');
  assert.equal((await probe.state()).seats.length, 1);
});

test('expired lobby seats release their positions and a remaining host can start', async (t) => {
  const f = await fixture(t);
  const {
    peers: [a, b, c],
    room: initial,
  } = await lobby(f, 3);
  const offline = await disconnect(a, b, initial);
  f.elapse(59_999);
  f.sweep();
  await refuse(b, command(offline, 'start'), offline);
  f.elapse(1);
  f.sweep();
  const released = await b.state((r) => r.version > offline.version);
  assert.deepEqual(
    released.seats.map((s) => s.id),
    [b.session.id, c.session.id]
  );
  assert.equal(released.hostId, b.session.id);
  assert.equal((await refuse(await f.connect(), { type: 'resume', ...a.session })).fatal, true);
  await refuse(b, command(released, 'start'), released);
  const { room: joined } = await enter(f, { type: 'join', code: released.code });
  const restarted = await apply(b, joined, 'start');
  assert.deepEqual(restarted.game.players.map((p) => p.gender), ['male', 'female', 'female']);
});

test('rematch requires all three original seats online and starts from zero', async (t) => {
  let randomValue = 0.9;
  const f = await fixture(t, { random: () => randomValue });
  const { peers, host, room: initial } = await start(f, 3);
  let room = initial;
  for (let i = 0; i < 300 && room.game.phase !== 'won'; i++) {
    const { phase, turnId, candidates } = room.game;
    const actor = peers.find((p) => p.session.id === turnId);
    const piece = room.game.players.find((p) => p.id === turnId);
    const action =
      phase === 'task' || phase === 'finish'
        ? room.game.pending.level === 5 ? { type: 'respond', accept: true } : { type: 'forfeit', penalty: 'drink' }
        : phase === 'drink' || phase === 'empty' ? { type: 'respond', accept: true }
        : phase === 'target'
          ? { type: 'target', id: candidates[0] }
          : piece.step === 0 && piece.startReady
            ? { type: 'start' }
            : roll;
    randomValue = action.type === 'roll' && piece.step >= 47 ? 0 : 0.9;
    room = await apply(actor, room, 'play', { action });
  }
  assert.equal(room.game.phase, 'won');
  await refuse(peers[1], command(room, 'again'), room);
  const waiting = await disconnect(peers[2], host, room);
  await refuse(host, command(waiting, 'again'), waiting);
  const back = await enter(f, { type: 'resume', ...peers[2].session });
  const waitingRoom = await apply(host, back.room, 'again');
  assert.equal(waitingRoom.game, null);
  assert.deepEqual(waitingRoom.seats, initial.seats);
  const restarted = await apply(host, waitingRoom, 'start');
  assert.deepEqual(
    restarted.game.players.map((p) => [p.id, p.step]),
    peers.map((p) => [p.session.id, 0])
  );
  assert.equal(restarted.game.turnNumber, 1);
  assert.equal(restarted.game.winnerId, null);
});

test('LAN invitations rank physical adapters first, keep virtual alternatives, and fall back to link-local', async (t) => {
  const ipv4 = (address) => ({ family: 'IPv4', address, internal: false });
  let interfaces = {
    'vEthernet (WSL)': [ipv4('172.27.96.1')],
    'vEthernet (Default Switch)': [ipv4('172.31.64.1')],
    'Ethernet 3': [ipv4('169.254.2.3')],
    'WLAN 2': [ipv4('10.0.1.10')],
    'Wi-Fi alias': [ipv4('10.0.1.10')],
    'Ethernet 2': [ipv4('192.168.0.20')],
    lo: [{ ...ipv4('127.0.0.1'), internal: true }],
    en6: [{ family: 'IPv6', address: '::1', internal: false }],
  };
  const f = await fixture(t, { listenHost: '0.0.0.0', getInterfaces: () => interfaces });
  const fetchOrigins = async () => (await (await fetch(`${f.origin}/api/lan`)).json()).origins;
  const { port } = new URL(f.origin);
  const urls = (addresses) => addresses.map((ip) => `http://${ip}:${port}`);
  const origins = await fetchOrigins();
  assert.deepEqual(origins.slice(0, 2).sort(), urls(['10.0.1.10', '192.168.0.20']).sort());
  assert.deepEqual(origins.slice(2).sort(), urls(['172.27.96.1', '172.31.64.1']).sort());
  interfaces = { 'Ethernet 3': [ipv4('169.254.2.3')] };
  assert.deepEqual(await fetchOrigins(), urls(['169.254.2.3']));
  interfaces = {};
  assert.deepEqual(await fetchOrigins(), []);
});

async function refusesUpgrade(url, status, options = {}, protocols = []) {
  const ws = new WebSocket(url, protocols, options);
  await assert.rejects(once(ws, 'open'), { message: `Unexpected server response: ${status}` });
}

test('production serves the SPA, WebSocket and LAN API at the same origin', async (t) => {
  const prefix = fileURLToPath(new URL('../server/.rooms-test-', import.meta.url));
  const distDir = await mkdtemp(prefix);
  const index = join(distDir, 'index.html');
  const script = join(distDir, 'main.js');
  await writeFile(index, '<title>room test</title>');
  await writeFile(script, 'console.log("room test");');
  t.after(async () => {
    await Promise.all([unlink(index), unlink(script)]);
    await rmdir(distDir);
  });
  const f = await fixture(t, { distDir });
  for (const path of ['/', '/invite/000002'])
    assert.equal(await (await fetch(f.origin + path)).text(), '<title>room test</title>');
  const asset = await fetch(`${f.origin}/main.js`);
  assert.match(asset.headers.get('content-type'), /javascript/);
  assert.equal(await asset.text(), 'console.log("room test");');
  assert.equal((await fetch(`${f.origin}/missing.js`)).status, 404);
  assert.equal((await fetch(`${f.origin}/api/nope`)).status, 404);
  assert.equal((await fetch(`${f.origin}/ws`)).status, 426);
  assert.equal((await fetch(`${f.origin}/api/lan`, { method: 'POST' })).status, 405);
  assert.deepEqual(await (await fetch(`${f.origin}/api/lan`)).json(), { origins: [] });
  await refusesUpgrade(f.wsUrl, 403, { origin: 'http://example.invalid' });
  await refusesUpgrade(f.wsUrl, 403, { origin: 'http://127.0.0.1:1' });
  await refusesUpgrade(f.wsUrl, 403, { origin: 'null' });
  await refusesUpgrade(f.wsUrl.replace('/ws', '/elsewhere'), 404);
  const { peer, room } = await enter(f, { type: 'create' }, { origin: undefined });
  assert.equal(room.hostId, peer.session.id);
});

test('frame and connection limits are enforced and a missed heartbeat starts disconnect grace', async (t) => {
  const f = await fixture(t, { maxConnections: 2, heartbeatMs: 150 });
  const { host, room } = await lobby(f, 1);
  const { peer: oversized, room: joined } = await enter(f, {
    type: 'join',
    code: room.code,
  });
  await refusesUpgrade(f.wsUrl, 503);
  const rejected = once(oversized.ws, 'close');
  oversized.ws.send('x'.repeat(1024 * 1024 + 1));
  assert.equal((await rejected)[0], 1009);
  await host.state(
    (r) => r.version > joined.version && !r.seats.find((s) => s.id === oversized.session.id).online
  );
  const silent = await enter(f, { type: 'resume', ...oversized.session }, { autoPong: false });
  const offline = await host.state(
    (r) => r.version > silent.room.version && r.seats.some((s) => !s.online)
  );
  assert.ok(offline.seats.find((s) => s.id === host.session.id).online);
  assert.equal(offline.seats.find((s) => s.id === silent.peer.session.id).online, false);
  const back = await enter(f, { type: 'resume', ...silent.peer.session });
  assert.deepEqual(
    back.room.seats.map((s) => s.online),
    [true, true]
  );
});

test('development HMR and room sockets share a port and stop together', async (t) => {
  const f = await fixture(t, { dev: true });
  assert.match(await (await fetch(f.origin)).text(), /\/@vite\/client/);
  const client = await (await fetch(`${f.origin}/@vite/client`)).text();
  const hmrUrl = new URL('/__vite_hmr', f.wsUrl);
  const wsToken = client.match(/const wsToken\s*=\s*"([^"]+)"/);
  if (wsToken) hmrUrl.searchParams.set('token', wsToken[1]);
  await refusesUpgrade(hmrUrl, 403, { origin: 'http://example.invalid' }, ['vite-hmr']);
  const hmr = new WebSocket(hmrUrl, 'vite-hmr', { origin: f.origin });
  const [hello] = await once(hmr, 'message');
  assert.equal(JSON.parse(hello).type, 'connected');
  const { host, room } = await lobby(f, 1);
  assert.equal(room.hostId, host.session.id);
  const bothClosed = Promise.all([once(hmr, 'close'), once(host.ws, 'close')]);
  await f.app.close();
  await bothClosed;
  await assert.rejects(fetch(`${f.origin}/api/lan`));
});

test('all three offline seats release a game room once the last grace expires', async (t) => {
  const f = await fixture(t, { maxRooms: 1 });
  const {
    peers: [a, b, c],
    room,
  } = await start(f, 3);
  const offline = await disconnect(a, b, room);
  f.elapse(61_000);
  await disconnect(b, c, offline);
  const closed = once(c.ws, 'close');
  c.ws.close();
  await closed;
  const probe = await f.connect();
  await refuse(probe, { type: 'create' });
  f.elapse(60_000);
  assert.equal((await refuse(probe, { type: 'resume', ...a.session })).fatal, true);
  probe.send({ type: 'create' });
  await probe.next('welcome');
});

test('three code-only seats share one resolved default card and retain it on resume', async (t) => {
  const f = await fixture(t);
  const { host, peers, room: initial } = await lobby(f, 3);
  let room = initial;
  assert.deepEqual(
    room.seats.map((s) => s.gender),
    ['male', 'female', 'female']
  );
  room = await apply(host, room, 'start');
  assert.deepEqual(
    room.game.players.map((p) => p.gender),
    ['male', 'female', 'female']
  );
  assert.equal(room.game.phase, 'roll');
  room = await leaveStart(peers, room, host.session.id);
  if (room.game.phase === 'target')
    room = await apply(host, room, 'play', {
      action: { type: 'target', id: room.game.candidates[0] },
    });
  const card = room.game.pending;
  assert.ok(card);
  assert.doesNotMatch(card.text, /[{}]/);
  assert.equal(card.participantIds.length, card.participants);
  assert.ok(card.participantIds.every((id) => peers.some((p) => p.session.id === id)));
  assert.doesNotMatch(JSON.stringify(room), /"tasks"|"trio"|"duo"|"paired"/);
  assert.deepEqual((await peers[1].state((r) => r.version === room.version)).game.pending, card);
  assert.deepEqual(
    (await enter(f, { type: 'resume', ...peers[2].session })).room.game.pending,
    card
  );
});

test('the room shares the host deck and its spent questions across seats and a reconnect', async (t) => {
  const f = await fixture(t, { random: () => 0 });
  const { host, peers, room: lobbyState } = await lobby(f, 3);
  const tasks = [1, 2, 4].map((level) => ({ kind: 'interaction', participants: 1, level, text: '房主自选 ' + level }));
  const deck = { id: PLAYABLE_THEMES[0].id, name: '本局题库', tasks };
  let room = await apply(host, lobbyState, 'start', { deck });
  // Every start roll misses (random 0), so each seat's penalty card comes from the host deck.
  const missAndDraw = async (expected) => {
    const peer = peers.find((p) => p.session.id === room.game.turnId);
    room = await apply(peer, room, 'play', { action: { type: 'roll' } });
    assert.equal(room.game.phase, 'task');
    assert.equal(room.game.pending.text, expected.text);
    assert.equal(room.game.pending.level, expected.level);
    assert.equal(room.game.pending.deckName, deck.name);
    assert.equal('drawnTexts' in room.game, false);
    return peer;
  };
  assert.equal(room.game.turnId, peers[0].session.id);
  let peer = await missAndDraw(tasks[0]);
  // Reconnect: the pending card and the turn come back unchanged.
  const offline = await disconnect(peer, peers[1], room);
  const returned = await enter(f, { type: 'resume', ...peer.session });
  assert.deepEqual(returned.room.game, offline.game);
  peers[0] = returned.peer;
  room = returned.room;
  room = await apply(peers[0], room, 'play', { action: { type: 'respond', accept: true } });

  // The spent L1 card never returns: the next miss climbs to L2, then L4.
  peer = await missAndDraw(tasks[1]);
  room = await apply(peer, room, 'play', { action: { type: 'respond', accept: true } });
  peer = await missAndDraw(tasks[2]);
  room = await apply(peer, room, 'play', { action: { type: 'respond', accept: true } });

  // Everything is spent: the first departure finds no card left.
  room = await leaveStart(peers, room);
  assert.equal(room.game.phase, 'empty');
  assert.equal(room.game.pending, null);
});
