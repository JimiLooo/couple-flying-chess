import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advance, createGame } from '../src/game/engine.ts';
import { loadLocal, newDefaultMatch, saveLocal } from '../src/game/local.ts';
import { layoutOf, planBoard } from '../src/game/rules.ts';
import { generateSpiralPath } from '../src/utils/gameLogic.ts';

const data = loadLocal({ getItem: () => null });
const { deck } = newDefaultMatch(data);
const seats = data.drafts.map((profile, i) => ({ id: profile.id, color: String(i), profile }));
const roll = { type: 'roll' };
function landing(game, step, deck) {
  const players = game.players.map((p) => p.id === game.turnId
    ? { ...p, step: step - 1, ...(step === 1 ? { startReady: true } : {}) }
    : p);
  return advance({ ...game, players }, game.turnId, step === 1 ? { type: 'start' } : roll, deck, () => 0);
}

test('the spiral starts on an empty square, colors each ring by level and only deals cards on task landings', () => {
  const path = generateSpiralPath();
  for (const first of [0, 1, 2]) {
    const game = createGame(seats, deck, () => (first + 0.1) / 3);
    assert.equal(game.phase, 'roll');
    assert.equal(game.turnNumber, 1);
    assert.equal(game.pending, null);
    assert.equal(game.selection, null);
    assert.deepEqual(game.drawnTexts, []);
    assert.equal(game.board[0].kind, 'start');
    const levels = [new Set(), new Set(), new Set()];
    const drinks = [0, 0, 0];
    for (let step = 1; step <= 48; step++) {
      const { r, c } = path[step];
      const ring = Math.min(r, c, 6-r, 6-c);
      const tile = game.board[step];
      if (tile.kind === 'drink') {
        assert.ok(step > 1 && step < 48);
        assert.notEqual(game.board[step - 1].kind, 'drink');
        drinks[ring]++;
      }
      assert.ok([[1,2], [3], [3,4,5], [5]][ring].includes(tile.level));
      if (ring < 3 && (tile.kind === 'interaction' || tile.kind === 'penalty')) levels[ring].add(tile.level);
      const dealt = landing(game, step, deck);
      if (tile.kind === 'drink') {
        assert.equal(dealt.phase, 'drink');
        assert.deepEqual(dealt.drawnTexts, []);
      } else if (tile.kind === 'blank') {
        assert.equal(dealt.phase, 'roll');
        assert.notEqual(dealt.turnId, game.turnId);
        assert.equal(dealt.selection, null);
      } else {
        assert.equal(dealt.selection.task.level, tile.level);
        const role = game.players[first].gender === 'male' ? 'male' : 'female1';
        const matchingKind = deck.tasks.some(t => t.level === tile.level && t.kind === tile.kind && (!t.main || t.main === role));
        if (matchingKind) assert.equal(dealt.selection.task.kind, tile.kind);
        assert.ok(deck.tasks.includes(dealt.selection.task));
        if (step === 48) assert.ok(['target', 'finish'].includes(dealt.phase));
      }
    }
    assert.deepEqual(drinks, [4, 2, 1]);
    assert.deepEqual(levels, [new Set([1,2]), new Set([3]), new Set([3,4,5])]);
  }
});

test('new boards randomize seven drinks and half as many blanks without replacing the endpoints', () => {
  const blankCounts = new Set();
  const drinkLayouts = new Set();
  const blankLayouts = new Set();
  for (let seed = 1; seed <= 120; seed++) {
    let state = seed;
    const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const { board } = createGame(seats, deck, random);
    const { drinks, blanks } = layoutOf(board);
    assert.equal(drinks.length, 7);
    assert.deepEqual([drinks.filter(i => i < 24).length, drinks.filter(i => i < 40 && i >= 24).length,
      drinks.filter(i => i >= 40).length], [4, 2, 1]);
    assert.ok(drinks.every((step, i) => !i || step > drinks[i - 1] + 1));
    assert.ok([3, 4].includes(blanks.length));
    assert.equal(new Set([...drinks, ...blanks]).size, drinks.length + blanks.length);
    assert.ok([...drinks, ...blanks].every(i => i > 1 && i < 48));
    assert.equal(board[0].kind, 'start');
    assert.equal(board[48].level, 5);
    assert.deepEqual(new Set(board.slice(40, 48).filter(t => ['interaction', 'penalty'].includes(t.kind)).map(t => t.level)), new Set([3, 4, 5]));
    blankCounts.add(blanks.length);
    drinkLayouts.add(drinks.join(','));
    blankLayouts.add(blanks.join(','));
  }
  assert.deepEqual(blankCounts, new Set([3, 4]));
  assert.ok(drinkLayouts.size > 1 && blankLayouts.size > 1);
});

test('new boards avoid three matching visible colors or types on the path and across every row and column', () => {
  const path = generateSpiralPath();
  const byRow = Array.from({ length: 7 }, () => Array(7));
  path.forEach(({ r, c }, step) => { byRow[r][c] = step; });
  const lines = [path.map((_, step) => step), ...byRow, ...byRow.map((_, c) => byRow.map(row => row[c]))];
  function verify(board) {
    const kinds = board.map((tile, step) => step === 48 ? 'finish' : tile.kind);
    const colors = board.map(tile => ['interaction', 'penalty'].includes(tile.kind) ? tile.level : tile.kind);
    for (const line of lines) for (let i = 2; i < line.length; i++) {
      const cells = line.slice(i - 2, i + 1);
      for (const values of [kinds, colors]) {
        assert.ok(new Set(cells.map(step => values[step])).size > 1, `three ${values[cells[0]]} at ${cells}`);
      }
    }
  }
  for (let seed = 0; seed < 160; seed++) {
    let state = seed;
    const random = seed < 2 ? () => seed * 0.999 : () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const game = createGame(seats, deck, random);
    verify(game.board);
    const moved = landing(game, game.board.findIndex(t => t.kind === 'blank'), deck);
    assert.deepEqual(moved.board, game.board);
    const db = new Map();
    const storage = { getItem: k => db.get(k), setItem: (k, v) => db.set(k, v) };
    saveLocal(storage, { ...data, match: { deck, game: moved } });
    assert.deepEqual(loadLocal(storage).match?.game, moved);
  }
});

test('a blank keeps the spent cards and the actual move, then passes to the next seat without a prompt', () => {
  const game = createGame(seats, deck, () => 0);
  game.drawnTexts = [deck.tasks[0].text];
  const step = game.board.findIndex(t => t.kind === 'blank');
  assert.ok(step > 0);
  const next = landing(game, step, deck);
  assert.equal(next.phase, 'roll');
  assert.equal(next.pending, null);
  assert.equal(next.selection, null);
  assert.deepEqual(next.candidates, []);
  assert.deepEqual(next.drawnTexts, game.drawnTexts);
  assert.deepEqual(next.lastMove, { turnNumber: 1, playerId: game.turnId, from: step - 1, roll: 1, path: [step] });
  assert.equal(next.players.find(p => p.id === game.turnId).step, step);
  assert.equal(next.turnId, game.players[1].id);
  assert.equal(next.turnNumber, 2);
  assert.deepEqual(layoutOf(next.board), layoutOf(game.board));
});

test('refresh keeps the current drink, blank, authored card and finish landing', () => {
  const game = createGame(seats, deck, () => 0);
  for (const step of [game.board.findIndex(t => t.kind === 'drink'), game.board.findIndex(t => t.kind === 'blank'), 1, 48]) {
    const dealt = landing(game, step, deck);
    const map = new Map();
    const storage = { getItem: (k) => map.get(k), setItem: (k,v) => map.set(k,v) };
    saveLocal(storage, { ...data, match: { deck, game: dealt } });
    assert.deepEqual(loadLocal(storage).match?.game, dealt);
  }
});

test('each match samples positions once and keeps them through the next player and refresh', () => {
  const positions = (g) => g.board.flatMap((t, i) => t.kind === 'drink' ? [i] : []);
  const game = createGame(seats, deck, () => 0);
  const another = createGame(seats, deck, () => 0.99);
  assert.notDeepEqual(positions(game), positions(another));
  const levels = (g, start, end) => g.board.slice(start, end).map(t => t.level);
  for (const [start, end] of [[1, 24], [40, 48]]) {
    assert.notDeepEqual(levels(game, start, end), levels(another, start, end));
    assert.deepEqual(levels(game, start, end).sort(), levels(another, start, end).sort());
  }
  const dealt = landing(game, positions(game)[0], deck);
  const next = advance(dealt, dealt.turnId, { type: 'respond', accept: true }, deck);
  assert.notEqual(next.turnId, game.turnId);
  assert.deepEqual(layoutOf(next.board), layoutOf(game.board));
  assert.deepEqual(levels(next, 1, 49), levels(game, 1, 49));
  const db = new Map();
  const storage = { getItem: (k) => db.get(k), setItem: (k, v) => db.set(k, v) };
  for (const state of [next, createGame(seats, deck, () => 0.99)]) {
    saveLocal(storage, { ...data, match: { deck, game: state } });
    assert.deepEqual(loadLocal(storage).match?.game, state);
  }
  assert.deepEqual(positions(createGame(seats, deck, () => 0, { drink: false, maxLevel: 5 })), []);
});

test('an in-progress four-drink game keeps the original squares and pending action on refresh', () => {
  const game = createGame(seats, deck, () => 0);
  delete game.fixedBoard;
  const oldLayout = { levels: layoutOf(game.board).levels, drinks: [6, 16, 32, 44], blanks: [] };
  game.board = planBoard(deck.tasks, game.rules, game.players[0].gender, oldLayout);
  for (const step of [1, 6, 48]) {
    const old = landing(game, step, deck);
    const snapshot = JSON.stringify({ ...data, match: { deck, game: old } });
    const restored = loadLocal({ getItem: key => key === 'couples-ludo:v7' ? snapshot : null }).match?.game;
    assert.deepEqual(restored, old);
  }
});

test('v6 replaces an old drink card with the direct drink rule and preserves its landing and turn', () => {
  const game = createGame(seats, deck, () => 0);
  const even = Array.from({ length: 23 }, (_, i) => 2 * (i + 1));
  game.board = planBoard(deck.tasks, game.rules, 'male', { ...layoutOf(game.board), drinks: even, blanks: [] });
  const landed = landing(game, 10, deck);
  const task = { kind: 'drink', level: game.board[10].level, participants: 1, text: '旧酒格' };
  const old = { ...landed, phase: 'task', bags: {}, selection: { task, deckName: '棋盘公共题' },
    pending: { ...task, participantIds: [game.turnId], agreedIds: [], declined: true } };
  const map = new Map([['couples-ludo:v6', JSON.stringify({ ...data, match: { deck, game: old } })]]);
  const storage = { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) };
  const migrated = loadLocal(storage);
  const resumed = migrated.match.game;
  assert.equal(resumed.board.filter((t) => t.kind === 'drink').length, 4);
  assert.equal(resumed.phase, 'drink');
  assert.equal(resumed.pending, null);
  assert.deepEqual(resumed.players, landed.players);
  assert.deepEqual(resumed.lastMove, landed.lastMove);
  assert.equal(resumed.turnId, landed.turnId);
  saveLocal(storage, migrated);
  assert.deepEqual(loadLocal(storage).match.game, resumed);
});

test('v5 opening cards and partner pickers resume at the first roll', () => {
  const game = createGame(seats, deck, () => 0);
  for (const phase of ['opening', 'target']) {
    const oldGame = { ...game, bags: {}, phase, board: Array(49).fill({ kind: 'interaction', level: 1 }) };
    const raw = JSON.stringify({ ...data, libraryEdition: 2, match: { deck, game: oldGame } });
    const restored = loadLocal({ getItem: (key) => key === 'couples-ludo:v5' ? raw : null }).match.game;
    assert.equal(restored.turnId, game.turnId);
    assert.equal(restored.phase, 'roll');
    assert.equal(restored.pending, null);
    assert.equal(restored.selection, null);
  }
});
