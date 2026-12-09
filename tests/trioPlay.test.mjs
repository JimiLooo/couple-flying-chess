import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_THEMES } from '../src/data/defaultThemes.ts';
import { createGame, advance } from '../src/game/engine.ts';
import { loadLocal, saveLocal, LOCAL_KEY } from '../src/game/local.ts';
import { validateDeck } from '../src/game/profile.ts';

const drafts = loadLocal({ getItem: () => null }).drafts;
const entries = drafts.map((p) => ({ ...p, profile: p, color: '#abc' }));
const rules = { drink: true, maxLevel: 5 };
const forfeit = (penalty) => ({ type: 'forfeit', penalty });
function resolveChoice(game, deck) {
  return game.phase === 'target' ? advance(game, game.turnId, { type: 'target', id: game.candidates.at(-1) }, deck) : game;
}
function land(game, deck, step) {
  const players = game.players.map((p) => p.id === game.turnId
    ? { ...p, step: step - 1, ...(step === 1 ? { startReady: true } : {}) }
    : p);
  return advance({ ...game, players }, game.turnId, step === 1 ? { type: 'start' } : { type: 'roll' }, deck, () => 0);
}
function reload(game, deck) {
  const db = new Map();
  const storage = { getItem: (k) => db.get(k) ?? null, setItem: (k,v) => db.set(k,v) };
  saveLocal(storage, { ...loadLocal(storage), drafts, match: { deck, game } });
  assert.ok(db.has(LOCAL_KEY));
  return loadLocal(storage).match?.game;
}

test('all 110 authored cards use the roller as main, choose the specified seats and resume their cast', () => {
  for (const theme of DEFAULT_THEMES) for (const card of theme.tasks) {
    for (const actorIndex of card.main === 'male' ? [0] : [1, 2]) {
      // Include a card for the other role so the table can serve every seat.
      const deck = validateDeck({ ...theme, tasks: [card, theme.tasks.find((t) => t.main !== card.main)] });
      const ready = createGame(entries, deck, () => (actorIndex + 0.1) / 3, rules);
      const step = ready.board.findIndex((t) => t.kind === card.kind && t.level === card.level);
      const game = land(ready, deck, step);
      assert.deepEqual(game.selection.task, card);
      assert.equal(game.phase === 'target', card.target === 'choose');
      if (game.phase === 'target') assert.deepEqual(reload(game, deck), game);
      const g = resolveChoice(game, deck);
      const ids = g.pending.participantIds;
      assert.equal(ids[0], drafts[actorIndex].id);
      assert.equal(ids.length, card.participants);
      assert.equal(new Set(ids).size, ids.length);
      assert.doesNotMatch(g.pending.text, /[{}]/);
      if (card.target === 'previous') assert.equal(ids[1], drafts[(actorIndex + 2) % 3].id);
      if (card.target === 'next') assert.equal(ids[1], drafts[(actorIndex + 1) % 3].id);
      if (card.target === 'male') assert.equal(ids[1], drafts[0].id);
      if (card.target === 'otherFemale') assert.equal(ids[1], drafts[3 - actorIndex].id);
      assert.deepEqual(reload(g, deck), g);
    }
  }
});

test('declining locks the card, only the roller settles it, and both options survive refresh', () => {
  const deck = validateDeck(DEFAULT_THEMES[3]);
  const ready = createGame(entries, deck, () => 0, { ...rules, maxLevel: 4 });
  ready.players[0].step = 46;
  for (const [random, step] of [[0.72, 45], [0.2, 48]]) {
    const g = resolveChoice(advance(ready, ready.turnId, { type: 'roll' }, deck, () => random), deck);
    assert.equal(g.players[0].step, step);
    assert.equal(g.winnerId, null);
    const partner = g.pending.participantIds[1];
    const declined = advance(g, partner, { type: 'respond', accept: false }, deck);
    assert.deepEqual(reload(declined, deck), declined);
    assert.throws(() => advance(declined, partner, forfeit('drink'), deck));
    assert.throws(() => advance(declined, g.turnId, { type: 'respond', accept: true }, deck));
    assert.throws(() => advance(declined, g.turnId, forfeit('invalid'), deck));
    const back = advance(declined, g.turnId, forfeit('retreat'), deck);
    assert.deepEqual(back.players.map((p) => p.step), [46, 0, 0]);
    assert.equal(back.turnId, drafts[1].id);
    assert.equal(back.pending, null);
    assert.equal(back.winnerId, null);
    const toast = advance(declined, g.turnId, forfeit('drink'), deck);
    assert.equal(toast.players[0].step, step);
    assert.equal(toast.winnerId, step === 48 ? g.turnId : null);
    assert.deepEqual(reload(back, deck), back);
    assert.deepEqual(reload(toast, deck), toast);
  }
});

test('each role gets an unused authored card at the next available level across the spiral', () => {
  for (const theme of DEFAULT_THEMES) {
    const deck = validateDeck(theme);
    for (const [seat, entry] of entries.entries()) {
      const ready = createGame(entries, deck, () => (seat + 0.1) / 3, rules);
      for (let step = 1; step <= 48; step++) {
        const g = resolveChoice(land(ready, deck, step), deck);
        const tile = ready.board[step];
        if (tile.kind === 'blank') {
          assert.equal(g.phase, 'roll');
          assert.deepEqual(g.drawnTexts, ready.drawnTexts);
        } else if (tile.kind === 'drink' || tile.level > theme.level) {
          assert.equal(g.phase, tile.kind === 'drink' ? 'drink' : 'empty');
          assert.equal(g.selection, null);
        } else {
          assert.equal(g.pending.level, theme.level);
          assert.equal(g.selection.task.main, entry.gender === 'male' ? 'male' : 'female1');
          assert.ok(deck.tasks.includes(g.selection.task));
        }
      }
    }
  }
  const deck = validateDeck(DEFAULT_THEMES[0]);
  const cards = deck.tasks.filter((t) => t.kind === 'interaction' && t.main === 'female1');
  let game = createGame(entries, deck, () => 0, rules);
  const drawn = [];
  while (drawn.length < cards.length) {
    const actor = game.players.find((p) => p.id === game.turnId);
    const ready = actor.step === 0
      ? { ...game, players: game.players.map((p) => p.id === actor.id ? { ...p, startReady: true } : p) }
      : game;
    const g = resolveChoice(advance(ready, ready.turnId, actor.step === 0 ? { type: 'start' } : { type: 'roll' }, deck, () => 0), deck);
    if (g.players.find((p) => p.id === g.turnId).gender === 'female') drawn.push(g.selection.task.text);
    game = advance(g, g.turnId, forfeit('retreat'), deck);
  }
  assert.equal(new Set(drawn).size, cards.length);
});

test('an older in-progress trio card keeps the cast that the table already saw', () => {
  const card = { kind: 'interaction', level: 1, participants: 3, text: '{女生1}和{女生2}一起给{男生}捏肩膀或按头。{男生}负责计时2分钟。' };
  const deck = { id: 'trio-sweet', name: '甜蜜日常（三人分工）', tasks: [card] };
  let game = createGame(entries, deck, () => 0, rules);
  game = land(game, deck, 1);
  const oldCast = { 男生: drafts[1].name, 女生1: drafts[2].name, 女生2: drafts[0].name };
  game.pending.text = card.text.replace(/\{(男生|女生[12])\}/g, (_, role) => oldCast[role]);
  assert.deepEqual(reload(game, deck).pending, game.pending);
  game.pending.text = '无法从牌面还原的内容';
  const restored = reload(game, deck).pending;
  assert.notEqual(restored.text, game.pending.text);
});
