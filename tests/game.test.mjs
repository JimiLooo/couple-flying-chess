import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advance, movementPath } from '../src/game/engine.ts';
import { validateDeck, validateIdentity } from '../src/game/profile.ts';
import { readTask } from '../src/game/tasks.ts';
import { forfeitDrinkLabel } from '../src/game/rules.ts';

const seats = ['阿林', '小满', '阿禾'].map((name, i) => ({
  id: String(i),
  color: 'pink',
  profile: { name, gender: i ? 'female' : 'male', avatar: 'fox' },
}));
const make = (text, participants = 1, kind = 'interaction', level = 1) => ({
  text,
  participants,
  kind,
  level,
});
const pack = (...tasks) => ({ id: 'mine', name: '自家题包', tasks });
const deck = pack(make('A'), make('B'), make('C'));
const roll = { type: 'roll' };
const skip = { type: 'forfeit', penalty: 'drink' };
const decline = { type: 'respond', accept: false };
const done = { type: 'respond', accept: true };
const act = (g, action, id = g.turnId, d = deck) => advance(g, id, action, d, () => 0);
const open = (entries = seats, rules, d = deck) => createGame(entries, d, () => 0, rules);
const at = (step, entries = seats, rules, d = deck) => {
  const g = open(entries, rules, d);
  g.players[0].step = step - 1;
  return g;
};

test('three distinct seats, random first player, direct first roll, cyclic turns', () => {
  for (const lineup of [
    seats.slice(1),
    [...seats, seats[0]],
    [seats[0], seats[1], seats[1]],
    seats.map((p) => ({ ...p, profile: seats[0].profile })),
  ])
    assert.throws(() => open(lineup));
  const g = createGame(seats, deck, () => 0.99);
  assert.equal(g.phase, 'roll');
  assert.equal(g.pending, null);
  assert.equal(g.turnId, '2');
  assert.throws(() => act(g, roll, '0'));
  assert.throws(() => act(g, skip, '0'));
  assert.throws(() => act(g, skip));
  assert.equal(g.turnNumber, 1);
  assert.equal(act(act(g, roll), done).turnId, '0');
});

test('disabling drinks and capping levels keeps all positions playable', () => {
  const full = pack(...[1, 2, 3, 4, 5].flatMap((l) =>
    ['interaction', 'drink', 'penalty'].map((k) => make(`${k}/${l}`, 1, k, l))));
  const g = open(seats, undefined, full);
  assert.equal(g.board.length, 49);
  assert.equal(g.board.filter(t => t.kind === 'drink').length, 7);
  const uncapped = open(seats, { drink: false, maxLevel: 5 }, full);
  const off = open(seats, { drink: false, maxLevel: 2 }, full);
  for (let step = 1; step <= 48; step++) {
    assert.equal(off.board[step].level, Math.min(2, uncapped.board[step].level));
    assert.ok(['interaction', 'penalty'].includes(off.board[step].kind));
  }
});

test('every final landing respects its ring, cap and available exact-level originals', () => {
  const sparse = pack(make('低等级'), make('only advanced', 2, 'interaction', 5));
  for (const maxLevel of [1, 2, 3, 4, 5]) for (let n = 1; n <= 48; n++) {
    const g = at(n, seats, { drink: true, maxLevel }, sparse);
    const landed = act(g, roll, '0', sparse);
    const tile = g.board[n];
    const eligible = sparse.tasks.filter((t) => t.level >= tile.level && t.level <= maxLevel);
    if (tile.kind === 'blank') {
      assert.equal(landed.phase, 'roll');
      assert.notEqual(landed.turnId, g.turnId);
    } else if (tile.kind === 'drink' || !eligible.length) {
      assert.equal(landed.phase, tile.kind === 'drink' ? 'drink' : 'empty');
      assert.equal(landed.selection, null);
    } else {
      assert.ok(eligible.includes(landed.selection.task));
      assert.equal(landed.selection.task.level, Math.min(...eligible.map((t) => t.level)));
      assert.equal(landed.selection.deckName, sparse.name);
    }
  }
  const low = pack(make('较低等级', 1, 'penalty', 2));
  assert.equal(act(at(3, seats, { drink: false, maxLevel: 5 }, low), roll, '0', low).pending.text, '较低等级');
});

test('a drawn text is spent across seats, kinds and levels, including declined cards, and a new match resets it', () => {
  const source = pack(make('同一道题'), make('同一道题', 1, 'penalty', 1), make('同一道题', 1, 'interaction', 2), make('二级', 1, 'interaction', 2), make('四级', 1, 'interaction', 4));
  let game = open(seats, undefined, source);
  const seen = [];
  for (const level of [1, 2, 4]) {
    game = act({ ...game, players: game.players.map(p => ({ ...p, step: 0 })) }, roll, game.turnId, source);
    assert.equal(game.selection.task.level, level);
    seen.push(game.selection.task.text);
    game = act(act(game, decline, game.turnId, source), { type: 'forfeit', penalty: 'retreat' }, game.turnId, source);
  }
  assert.deepEqual(seen, ['同一道题', '二级', '四级']);
  game = act(game, roll, game.turnId, source);
  assert.equal(game.phase, 'empty');
  assert.deepEqual(game.drawnTexts, seen);
  assert.equal(act(open(seats, undefined, source), roll, '0', source).selection.task.text, seen[0]);
});

test('partner choice favors occupants, one card per landing and no movement on skip', () => {
  const duo = pack(make('{当前玩家}邀请{搭档}猜词。', 2));
  const g = at(1, seats, undefined, duo);
  g.players[1].step = g.players[2].step = 1;
  const choice = act(g, roll, '0', duo);
  assert.deepEqual(choice.candidates, ['1', '2']);
  assert.throws(() => act(choice, { type: 'target', id: '1' }, '2', duo));
  const card = act(choice, { type: 'target', id: '2' }, '0', duo);
  assert.equal(card.pending.text, '阿林邀请阿禾猜词。');
  assert.deepEqual(card.pending.participantIds, ['0', '2']);
  assert.deepEqual(
    act(act(card, decline, '2', duo), skip, '0', duo).players.map((p) => p.step),
    [1, 1, 1]
  );
  g.players[2].step = 0;
  assert.deepEqual(act(g, roll, '0', duo).pending.participantIds, ['0', '1']);
});

test('task refusal labels follow the level drink rule', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(forfeitDrinkLabel), ['喝一口', '喝两口', '喝三口', '喝一杯', '不可拒绝']);
});

test('task refusal uses the card level for the drink copy and L5 cannot be refused', () => {
  for (const level of [1, 2, 3, 4]) {
    const source = pack(make(`L${level}`, 1, 'interaction', level));
    const ready = open(seats, undefined, source);
    const step = ready.board.findIndex((tile) => tile.kind === 'interaction' && tile.level === level);
    assert.ok(step > 0);
    const game = act(at(step, seats, undefined, source), roll, '0', source);
    const declined = act(game, decline, '0', source);
    const settled = act(declined, skip, '0', source);
    assert.equal(settled.lastForfeit.drinkLevel, level);
  }

  const source = pack(make('L5', 1, 'interaction', 5));
  const ready = open(seats, undefined, source);
  const step = ready.board.findIndex((tile) => tile.kind === 'interaction' && tile.level === 5);
  const game = act(at(step, seats, undefined, source), roll, '0', source);
  assert.throws(() => act(game, decline, '0', source), /L5.*不能拒绝/);
});

test('drink landings require the drink confirmation and cannot be refused', () => {
  const ready = open(seats);
  const step = ready.board.findIndex((tile) => tile.kind === 'drink');
  assert.ok(step > 0);
  const game = act(at(step, seats), roll, '0');
  assert.equal(game.phase, 'drink');
  assert.throws(() => act(game, { type: 'forfeit', penalty: 'retreat' }), /喝酒位不能拒绝/);
  assert.equal(act(game, done).phase, 'roll');
});

test('ordinary cards are completed by the roller and cannot be redrawn', () => {
  const custom = pack(make('约会 A', 2, 'interaction', 2), make('约会 B', 2, 'interaction', 2));
  const g = at(3, seats, { drink: false, maxLevel: 5 }, custom);
  g.players[1].step = 3;
  const card = act(g, roll, '0', custom);
  assert.equal(card.pending.kind, 'interaction');
  assert.equal(act(card, done, '0', custom).turnId, '1');
  assert.throws(() => act(card, done, '1', custom));
  for (const legacy of [{ type: 'consent' }, { type: 'redraw' }])
    assert.throws(() => act(card, legacy, '1', custom), /当前步骤/);
  for (const op of [decline, skip]) assert.throws(() => act(card, op, '2', custom));
  const declined = act(card, decline, '1', custom);
  assert.throws(() => act(declined, done, '0', custom));
  assert.deepEqual(act(declined, skip, '0', custom).players.map((p) => p.step), [3, 3, 0]);
});

test('only final landing counts after a bounce and resolving the finish card awards the win', () => {
  const finalDeck = pack(...deck.tasks, make('终点题', 3, 'interaction', 5));
  const g = at(47, seats, undefined, finalDeck);
  const bounce = advance(g, '0', roll, finalDeck, () => 0.7);
  assert.deepEqual(bounce.lastMove.path, movementPath(46, 5));
  assert.equal(bounce.players[0].step, 45);
  assert.equal(bounce.winnerId, null);
  g.players[0].step = 47;
  const win = act(g, roll, '0', finalDeck);
  assert.equal(win.phase, 'finish');
  assert.equal(win.winnerId, null);
  assert.equal(act(win, done).winnerId, '0');
  assert.ok(win.pending.text);
  assert.throws(() => act(win, skip), /L5.*不能拒绝/);
  assert.throws(() => act(win, roll));
});

test('card schema validates cast, roles, metadata and substitutes nicknames exactly once', () => {
  const task = make('{女生1}出题，{男生}猜，{女生2}计时。', 3);
  const renamed = seats.map((p, i) => ({
    ...p,
    profile: { ...p.profile, name: i ? '小红' : '${女生1}' },
  }));
  assert.equal(
    act(at(1, renamed, undefined, pack(task)), roll, '0', pack(task)).pending.text,
    '小红（2号位）出题，${女生1}猜，小红（3号位）计时。'
  );
  for (const bad of [
    '',
    make(''),
    make('a'.repeat(501)),
    make('{第三人}', 2),
    make('{女生1}', 1),
    make('{搭档}'),
    make('{错误}'),
    make('X', 4),
    make('X', 1, 'other'),
    make('X', 1, 'blank'),
    make('X', 2, 'interaction', 6),
  ]) {
    assert.equal(readTask(bad), null);
    assert.throws(() => validateDeck(pack(bad)));
  }
  assert.throws(() => validateIdentity({ ...seats[0].profile, avatar: 'bad' }));
});

test('the last interaction tile can use a level-five card only at a level-five table', () => {
  const high = pack(make('最高等级的自定义邀请', 1, 'interaction', 5), make('普通题'));
  const highRules = { drink: true, maxLevel: 5 };
  assert.equal(act(at(45, seats, highRules, high), roll, '0', high).pending.text, high.tasks[0].text);
  assert.equal(act(at(45, seats, { ...highRules, maxLevel: 3 }, high), roll, '0', high).phase, 'empty');
  const drink = pack(make('祝词', 1, 'drink', 1), make('普通题'));
  assert.equal(act(at(2, seats, highRules, drink), roll, '0', drink).phase, 'drink');
});

test('ordinary cards keep the printed level and reject redraw actions', () => {
  const choices = pack(make('本包 L2', 2, 'interaction', 2), make('另一张 L2', 2, 'interaction', 2), make('本包 L1', 2, 'interaction', 1));
  const g = at(3, seats, { drink: false, maxLevel: 5 }, choices);
  g.players[1].step = 3;
  const card = act(g, roll, '0', choices);
  assert.equal(card.pending.level, 2);
  assert.equal('canRedraw' in card.pending, false);
  assert.throws(() => act(card, { type: 'redraw' }, '1', choices), /当前步骤/);
  assert.deepEqual(card.drawnTexts, [card.selection.task.text]);
});
