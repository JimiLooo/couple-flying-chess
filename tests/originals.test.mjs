import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PLAYABLE_THEMES } from '../src/data/defaultThemes.ts';
import { newMatch, loadLocal } from '../src/game/local.ts';
import { advance } from '../src/game/engine.ts';

// SHA-256 of the author's ordered { text, main } entries before adapting them to the board.
const originals = {
  'trio-sweet': 'cfbc4252508bf627689bb9498d0a06b80c17c6e9c90e78b2dfa555979ba3db3b',
  'trio-love': '4edcaba072518eb2fe8c6aba82514f90a50afc1f4d30cf4a067928c65659bd14',
  'trio-couple': 'c10ce3089542fe3ec23ed9e4e888dffdfe850fc4bb3950f64d8444c9c2d8db00',
  'trio-intimate': '4af3d607768ed2a2f90ef401f8a5b24891ab4bd45023aace1d65de62f2bb03fd',
  'trio-advanced': '10a1329364c50f0f1e605f4480631c1029d7fd5665dbe86fb1339957e56ec4b5',
};
const drafts = loadLocal({ getItem: () => null }).drafts;
const own = {
  id: 'own',
  name: '自选包',
  tasks: [{ kind: 'drink', level: 2, participants: 1, text: '我自己的旧题' }],
};
const skip = { type: 'forfeit', penalty: 'drink' };

test('each playable built-in contains precisely the original task text, roles and order', () => {
  const trios = PLAYABLE_THEMES.filter((t) => t.id.startsWith('trio-'));
  assert.deepEqual(
    trios.map((t) => t.id),
    Object.keys(originals)
  );
  for (const theme of trios) {
    const cards = theme.tasks.map(({ text, main }) => ({ text, main }));
    assert.equal(cards.length, 22);
    assert.equal(createHash('sha256').update(JSON.stringify(cards)).digest('hex'), originals[theme.id]);
  }
});

test('each default landing deals an authored card at its level or resolves a special square without drawing', () => {
  assert.deepEqual(PLAYABLE_THEMES.map((t) => t.id), ['spiral-mix', ...Object.keys(originals)]);
  const { game, deck } = newMatch(drafts, PLAYABLE_THEMES[0]);
  assert.deepEqual(game.rules, { drink: true, maxLevel: 5 });
  for (let step = 1; step <= 48; step++) {
    const players = game.players.map((p) => p.id === game.turnId
      ? { ...p, step: step - 1, ...(step === 1 ? { startReady: true } : {}) }
      : p);
    const landed = advance({ ...game, players }, game.turnId, step === 1 ? { type: 'start' } : { type: 'roll' }, deck, () => 0);
    const tile = game.board[step];
    if (tile.kind === 'drink' || tile.kind === 'blank') {
      assert.equal(landed.phase, tile.kind === 'drink' ? 'drink' : 'roll');
      assert.equal(landed.selection, null);
      assert.equal(landed.pending, null);
      assert.deepEqual(landed.drawnTexts, game.drawnTexts);
    } else {
      assert.equal(landed.selection.deckName, deck.name);
      assert.equal(landed.selection.task.level, tile.level);
      assert.ok(deck.tasks.includes(landed.selection.task));
    }
  }
});

test('a missing level in a personal pack leaves the landing playable without drawing a substitute', () => {
  const sparse = { ...own, tasks: [{ ...own.tasks[0], kind: 'interaction' }] };
  const { game, deck } = newMatch(drafts, sparse);
  const step = game.board.findIndex((tile) => tile.level === 3 && tile.kind === 'interaction');
  const players = game.players.map((p) => p.id === game.turnId
    ? { ...p, step: step - 1, ...(step === 1 ? { startReady: true } : {}) }
    : p);
  const landed = advance({ ...game, players }, game.turnId, step === 1 ? { type: 'start' } : { type: 'roll' }, deck, () => 0);
  assert.equal(landed.phase, 'empty');
  assert.equal(landed.selection, null);
  assert.deepEqual(landed.drawnTexts, game.drawnTexts);
  assert.equal(advance(landed, landed.turnId, { type: 'respond', accept: true }, deck).turnNumber, 2);
});

test('preparation rejects a pack with no usable cards without crossing a level cap', () => {
  assert.throws(() => newMatch(drafts, own, { drink: false, maxLevel: 5 }), /没有可用/);
  assert.throws(() => newMatch(drafts, own, { drink: true, maxLevel: 1 }), /没有可用/);
  const legacyPack = { ...own, tasks: own.tasks.map((t) => ({ ...t, kind: 'adult' })) };
  assert.throws(() => newMatch(drafts, legacyPack, { drink: true, maxLevel: 1 }), /没有可用/);
  const { game, deck } = newMatch(
    drafts,
    legacyPack,
    { drink: true, maxLevel: 2 }
  );
  assert.equal(deck.tasks[0].kind, 'interaction');
  const regular = game.board.findIndex((t, i) => i < 48 && t.kind === 'interaction' && t.level === 2);
  for (const step of [regular, 48]) {
    const players = game.players.map((p) => p.id === game.turnId
      ? { ...p, step: step - 1, ...(step === 1 ? { startReady: true } : {}) }
      : p);
    const card = advance({ ...game, players }, game.turnId, step === 1 ? { type: 'start' } : { type: 'roll' }, deck, () => 0);
    assert.equal(card.pending.kind, 'interaction');
    assert.equal('canRedraw' in card.pending, false);
    const settled = advance(card, card.turnId, { type: 'respond', accept: true }, deck);
    assert.equal(settled.phase, step === 48 ? 'won' : 'roll');
    assert.throws(() => advance(card, card.turnId, { type: 'redraw' }, deck), /当前步骤/);
    assert.equal(advance(card, card.turnId, skip, deck).pending, null);
  }
});
