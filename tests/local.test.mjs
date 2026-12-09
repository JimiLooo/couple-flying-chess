import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAYABLE_THEMES } from '../src/data/defaultThemes.ts';
import { loadLocal, newMatch, saveLocal, LEGACY_KEY, LOCAL_KEY } from '../src/game/local.ts';
import { advance } from '../src/game/engine.ts';
import { validateDeck } from '../src/game/profile.ts';

const v2 = 'couples-ludo:v2';
const pack = {
  id: 'mine',
  name: '自定义',
  desc: '',
  audience: 'common',
  tasks: [
    {
      text: '{男生}出题，{女生1}猜，{女生2}计时。',
      participants: 3,
      kind: 'interaction',
      level: 1,
    },
  ],
};
const store = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
};

test('built-in trio decks pass the same validator as imports, archived IDs stay reference-only', () => {
  assert.ok(PLAYABLE_THEMES.length);
  for (const theme of PLAYABLE_THEMES) assert.deepEqual(validateDeck(theme).tasks, theme.tasks);
  for (const id of ['sweet', 'love', 'couple', 'intimate', 'advanced']) {
    assert.throws(() => validateDeck({ ...pack, id }), /经典主题已移除/);
  }
});

test('fresh table is playable with three seats, a single shared theme and a resumable match', () => {
  const db = store();
  const data = loadLocal(db);
  assert.deepEqual(
    data.drafts.map((d) => d.gender),
    ['male', 'female', 'female']
  );
  assert.deepEqual(data.drafts.map((d) => d.name), ['妙', '丽', '慧']);
  assert.equal(data.themeId, PLAYABLE_THEMES[0].id);
  data.match = newMatch(data.drafts, PLAYABLE_THEMES[0]);
  saveLocal(db, data);
  assert.deepEqual(loadLocal(db), data);
  assert.deepEqual(
    JSON.parse(db.getItem(LOCAL_KEY)).themes,
    [],
    'unedited built-ins follow future content releases'
  );
});

test('old two-player saves retain the library and configured names and add a third setup seat', () => {
  const db = store();
  const legacy = JSON.stringify({
    view: 'game',
    themes: [pack],
    players: [
      { id: 0, name: '北北', themeId: 'mine', step: 6 },
      { id: 1, name: '东东', themeId: 'mine', step: 8 },
    ],
  });
  db.setItem(LEGACY_KEY, legacy);
  const data = loadLocal(db);
  assert.deepEqual(
    data.drafts.map((d) => d.name),
    ['北北', '东东', '慧']
  );
  assert.equal(data.match, null);
  assert.equal(data.themeId, pack.id);
  saveLocal(db, data);
  assert.deepEqual(loadLocal(db), data);
  assert.equal(db.getItem(LEGACY_KEY), legacy);
});

test('v2 roster and deck migration keeps old references and snapshots outside the active trio rules', () => {
  const db = store();
  const drafts = loadLocal(db).drafts.map((d) => ({ ...d, themeId: pack.id }));
  const archive = { ...pack, id: 'sweet', tasks: ['自己的旧卡'] };
  const oldRoles = {
    ...pack,
    id: 'old-roles',
    tasks: [{ trio: '{执行者}出题，{搭档}猜，{第三人}计时', duo: '两人猜' }],
  };
  const round = newMatch(drafts, pack);
  const oldGame = {
    ...round.game,
    board: Array(49).fill('blank'),
    phase: 'roll',
    pending: null,
    players: round.game.players.map((p) => ({ ...p, deckName: pack.name })),
  };
  const oldMatch = {
    game: oldGame,
    decks: Object.fromEntries(drafts.map((d) => [d.id, pack.tasks])),
  };
  const saved = { drafts, themes: [pack, archive, oldRoles], match: oldMatch };
  db.setItem(v2, JSON.stringify(saved));
  const migrated = loadLocal(db);
  assert.equal(migrated.match.game.turnId, round.game.turnId);
  assert.equal(migrated.match.game.phase, 'roll');
  assert.deepEqual(migrated.match.deck, round.deck);
  assert.equal(migrated.themeId, pack.id);
  assert.deepEqual(migrated.referenceEdits.map((t) => t.id).sort(), ['old-roles', 'sweet']);
  assert.ok(!migrated.themes.some((t) => ['old-roles', 'sweet'].includes(t.id)));
  for (const count of [2, 4, 6]) {
    const oldPlayers = Array.from({ length: count }, (_, i) => ({
      ...oldGame.players[i % 3],
      id: 'p' + i,
    }));
    db.setItem(
      v2,
      JSON.stringify({
        ...saved,
        drafts: oldPlayers.map((p) => ({ ...p, themeId: pack.id })),
        match: { ...oldMatch, game: { ...oldGame, players: oldPlayers } },
      })
    );
    const result = loadLocal(db);
    assert.equal(result.match, null);
    assert.equal(result.drafts.length, 3);
    assert.equal(new Set(result.drafts.map((d) => d.id)).size, 3);
    assert.ok(result.themes.some((t) => t.id === pack.id));
  }
  saveLocal(db, migrated);
  assert.deepEqual(loadLocal(db), migrated);
});

test('invalid saved lineups or damaged games never open as a match; library stays editable', () => {
  const db = store();
  const data = loadLocal(db);
  data.themes.push(pack);
  data.match = newMatch(data.drafts, pack);
  data.match.game.players[0].gender = 'female';
  saveLocal(db, data);
  assert.equal(loadLocal(db).match, null);
  assert.ok(loadLocal(db).themes.some((t) => t.id === pack.id));
  db.setItem(LOCAL_KEY, '{');
  assert.equal(loadLocal(db).drafts.length, 3);
});

test('v3 restores a legacy text card as a playable three-person L5 interaction', () => {
  const db = store();
  const draft = loadLocal(db).drafts;
  const old = { ...pack, tasks: ['原版私密题', ...pack.tasks] };
  const previous = newMatch(draft, pack).game;
  const actor = previous.players.find((p) => p.id === previous.turnId);
  actor.step = 48;
  const game = {
    ...previous,
    board: Array(49).fill('blank'),
    phase: 'finish',
    turnNumber: 17,
    pending: { kind: 'trap', text: '原版私密题' },
  };
  const source = JSON.stringify({
    drafts: draft,
    themeId: old.id,
    themes: [old],
    match: { game, deck: old },
  });
  db.setItem('couples-ludo:v3', source);
  const migrated = loadLocal(db);
  const active = migrated.themes.find((t) => t.id === old.id);
  assert.equal(active.tasks[0].kind, 'interaction');
  assert.equal(active.tasks[0].text, '原版私密题');
  assert.equal(migrated.match.game.board[48].level, 5);
  assert.equal(migrated.match.game.turnNumber, 17);
  assert.deepEqual(migrated.match.game.players, previous.players);
  assert.equal(migrated.match.game.pending.text, active.tasks[0].text);
  saveLocal(db, migrated);
  assert.deepEqual(loadLocal(db), migrated);
  assert.equal(db.getItem('couples-ludo:v3'), source);
});

test('v7 restores a legacy task in the picker and on the table, and drops its obsolete fields', () => {
  const db = store();
  const data = loadLocal(db);
  const match = newMatch(
    data.drafts,
    { ...pack, tasks: [...pack.tasks, { kind: 'interaction', level: 2, participants: 2, text: '本包双人题' }] },
    data.rules
  );
  const id = match.game.turnId;
  const taskStep = match.game.board.findIndex((t) => t.kind === 'interaction' && t.level === 2);
  const actor = match.game.players.find((p) => p.id === id);
  actor.step = taskStep - 1;
  if (taskStep === 1) actor.startReady = true;
  match.game = advance(
    match.game,
    id,
    taskStep === 1 ? { type: 'start' } : { type: 'roll' },
    match.deck,
    () => 0
  );
  function reloadLegacy() {
    saveLocal(db, { ...data, match });
    const snapshot = JSON.parse(db.getItem(LOCAL_KEY));
    const { deck, game } = snapshot.match;
    deck.tasks.find(t => t.level === 2).kind = 'adult';
    game.rules.adult = true;
    for (const tile of game.board) if (tile.kind === 'interaction' && tile.level === 2) tile.kind = 'adult';
    game.selection.task.kind = 'adult';
    if (game.pending) Object.assign(game.pending, { kind: 'adult', agreedIds: [id], canRedraw: true });
    db.setItem(LOCAL_KEY, JSON.stringify(snapshot));
    return loadLocal(db).match;
  }
  assert.equal(match.game.phase, 'target');
  assert.deepEqual(reloadLegacy(), match);
  match.game = advance(match.game, id, { type: 'target', id: match.game.candidates[0] }, match.deck);
  const restored = reloadLegacy();
  assert.deepEqual(restored, match);
  assert.equal(advance(restored.game, id, { type: 'respond', accept: true }, restored.deck).phase, 'roll');
  const broken = JSON.parse(db.getItem(LOCAL_KEY));
  broken.match.game.drawnTexts.push('这张题不在本局题库');
  db.setItem(LOCAL_KEY, JSON.stringify(broken));
  assert.equal(loadLocal(db).match, null);
});

test('refresh preserves the start misses and a six that is ready to start', () => {
  const db = store();
  const data = loadLocal(db);
  const match = newMatch(data.drafts, pack, data.rules);
  const [missed, ready] = match.game.players;
  missed.startMisses = 3;
  ready.startReady = true;
  match.game.turnId = missed.id;
  match.game.lastMove = {
    turnNumber: match.game.turnNumber,
    playerId: missed.id,
    from: 0,
    roll: 2,
    path: [],
    start: true,
  };
  saveLocal(db, { ...data, match });
  const restored = loadLocal(db).match?.game;
  assert.equal(restored?.players.find((p) => p.id === missed.id)?.startMisses, 3);
  assert.equal(restored?.players.find((p) => p.id === ready.id)?.startReady, true);
  assert.deepEqual(restored?.lastMove, match.game.lastMove);
});

test('refresh keeps the miss count so manual departure stays available', () => {
  const db = store();
  const data = loadLocal(db);
  const match = newMatch(data.drafts, pack, data.rules);
  const actor = match.game.players.find((p) => p.id === match.game.turnId);
  match.game = advance(match.game, actor.id, { type: 'roll' }, match.deck, () => 0);
  assert.equal(match.game.phase, 'task');
  match.game = advance(match.game, match.game.turnId, { type: 'respond', accept: true }, match.deck, () => 0);
  assert.equal(match.game.phase, 'roll');
  assert.equal(match.game.players.find((p) => p.id === actor.id).startMisses, 1);
  assert.equal(match.game.players.find((p) => p.id === actor.id).startReady, undefined);
  saveLocal(db, { ...data, match });
  const restored = loadLocal(db).match?.game;
  assert.equal(restored?.phase, 'roll');
  assert.equal(restored?.players.find((p) => p.id === actor.id)?.startReady, undefined);
  assert.equal(restored?.players.find((p) => p.id === actor.id)?.startMisses, 1);
});

test('refresh keeps a taken-off piece on the start square for its extra roll', () => {
  const db = store();
  const data = loadLocal(db);
  const match = newMatch(data.drafts, pack, data.rules);
  const actor = match.game.players.find((p) => p.id === match.game.turnId);
  match.game.players.find((p) => p.id === actor.id).startMisses = 1;
  match.game = advance(match.game, actor.id, { type: 'ready' }, match.deck, () => 0);
  const takenOff = match.game.players.find((p) => p.id === actor.id);
  assert.equal(takenOff.step, 0);
  assert.equal(takenOff.airborne, true);
  assert.equal(match.game.turnId, actor.id);
  saveLocal(db, { ...data, match });
  const restored = loadLocal(db).match?.game;
  const piece = restored?.players.find((p) => p.id === actor.id);
  assert.equal(piece?.step, 0);
  assert.equal(piece?.airborne, true);
  assert.equal(restored?.turnId, actor.id);
  assert.equal(restored?.phase, 'roll');
  assert.deepEqual(restored?.lastMove, match.game.lastMove);
});

test('refresh preserves the start-failure card waiting on the start square', () => {
  const db = store();
  const data = loadLocal(db);
  const match = newMatch(data.drafts, pack, data.rules);
  const actor = match.game.players.find((p) => p.id === match.game.turnId);
  match.game = advance(match.game, actor.id, { type: 'roll' }, match.deck, () => 0);
  assert.equal(match.game.phase, 'task');
  assert.equal(match.game.players.find((p) => p.id === actor.id).step, 0);
  assert.deepEqual(match.game.drawnTexts, [pack.tasks[0].text]);
  saveLocal(db, { ...data, match });
  const restored = loadLocal(db).match?.game;
  assert.equal(restored?.phase, 'task');
  assert.equal(restored?.pending?.text, match.game.pending?.text);
  assert.equal(restored?.players.find((p) => p.id === actor.id).step, 0);
  assert.deepEqual(restored?.drawnTexts, match.game.drawnTexts);
});

test('merging old categories keeps a dealt card across refreshes even when its tile now prefers a different kind', () => {
  const db = store();
  const data = loadLocal(db);
  const tasks = ['interaction', 'penalty', 'adult'].map(kind => ({ kind, text: kind + ' 题', level: 1, participants: 1 }));
  const deck = { ...pack, tasks };
  const { game } = newMatch(data.drafts, deck, { drink: false, maxLevel: 1 });
  const actor = game.players.find(p => p.id === game.turnId);
  actor.step = 9;
  delete game.fixedBoard;
  // The old table cycled through three kinds. Step 9 was a penalty, now it is an interaction.
  game.board = game.board.map((tile, i) => i === 0 ? tile : { ...tile, kind: tasks[Math.floor((i - 1) / 2) % 3].kind });
  game.phase = 'task';
  game.rules.adult = true;
  game.drawnTexts = [tasks[1].text];
  game.selection = { task: tasks[1], deckName: deck.name };
  game.pending = { ...tasks[1], deckName: deck.name, participantIds: [actor.id] };
  db.setItem(LOCAL_KEY, JSON.stringify({ ...data, match: { game, deck } }));
  const migrated = loadLocal(db);
  assert.equal(migrated.match?.game.pending?.text, tasks[1].text);
  assert.equal(migrated.match.game.board[actor.step].kind, 'interaction');
  assert.deepEqual(migrated.match.game.drawnTexts, game.drawnTexts);
  saveLocal(db, migrated);
  assert.deepEqual(loadLocal(db).match, migrated.match);
});

test('an empty finish from an old opt-out game can now draw the available interaction', () => {
  const db = store();
  const data = loadLocal(db);
  const legacyCard = { kind: 'adult', level: 5, participants: 1, text: '旧终点题' };
  const deck = { ...pack, tasks: [...pack.tasks, legacyCard] };
  const { game } = newMatch(data.drafts, deck, { drink: false, maxLevel: 5 });
  game.players.find(p => p.id === game.turnId).step = 48;
  game.rules.adult = false;
  game.phase = 'empty';
  game.drawnTexts = [pack.tasks[0].text];
  db.setItem(LOCAL_KEY, JSON.stringify({ ...data, match: { game, deck } }));
  const migrated = loadLocal(db);
  const resumed = migrated.match.game;
  assert.equal(resumed.phase, 'finish');
  assert.equal(resumed.pending.kind, 'interaction');
  assert.deepEqual(resumed.drawnTexts, [...game.drawnTexts, legacyCard.text]);
  assert.equal(advance(resumed, game.turnId, { type: 'respond', accept: true }, migrated.match.deck).winnerId, game.turnId);
  saveLocal(db, migrated);
  assert.deepEqual(loadLocal(db).match, migrated.match);
});

test('v4 migration removes bundled preview cards and redeals a pending supplement without losing the turn or user edits', () => {
  const db = store();
  const base = loadLocal(db);
  const builtIn = PLAYABLE_THEMES.find((t) => t.id === 'trio-sweet');
  const preview = { kind: 'interaction', level: 1, participants: 2, text: '{当前玩家}用三个词描述一种水果，请{搭档}猜。' };
  const edited = { ...preview, text: '我改过的题目' };
  const retired = { kind: 'adult', level: 1, participants: 2, text: '两人各分享一个让自己心动的小细节。' };
  const shoulder = { text: '{女生1}和{女生2}一起给{男生}捏肩膀或按头。{男生}负责计时2分钟。', kind: 'interaction', participants: 3, level: 1 };
  const legacyShoulder = { ...shoulder, kind: 'adult' };
  const snapshot = { ...builtIn, name: '改过名字', tasks: [preview, retired, legacyShoulder, edited] };
  const match = newMatch(base.drafts, builtIn);
  const actor = match.game.players.find((p) => p.id === match.game.turnId);
  actor.step = 1;
  const game = { ...match.game, candidates: [], board: ['start', ...Array(47).fill('interaction'), 'finish'], turnNumber: 8, phase: 'task',
    bags: { 'table/drink/2': { remaining: [1], last: 0 }, 'deck/interaction/1': { remaining: [16], last: 0 } },
    selection: { task: preview, deckName: '公共补充题' }, pending: { ...preview, deckName: '公共补充题', participantIds: [actor.id], agreedIds: [] } };
  const saved = JSON.stringify({ ...base, themes: [snapshot, { ...pack, tasks: [preview] }], match: {deck: snapshot, game} });
  db.setItem('couples-ludo:v4', saved);
  const restored = loadLocal(db);
  assert.deepEqual(restored.themes.find((t) => t.id === builtIn.id), builtIn);
  const active = restored.themes.find((t) => t.id === `saved-${builtIn.id}`);
  assert.deepEqual(active.tasks, [shoulder, edited]);
  assert.deepEqual(restored.themes.find((t) => t.id === pack.id).tasks, [preview]);
  assert.deepEqual(restored.match.deck.tasks, active.tasks);
  assert.equal(restored.match.game.turnNumber, 8);
  assert.equal(restored.match.game.turnId, actor.id);
  assert.deepEqual(restored.match.game.players, game.players);
  const { board, selection, drawnTexts, phase } = restored.match.game;
  // The old interaction/L1 bag was opened before its bundled preview card was removed.
  assert.ok(drawnTexts.includes(edited.text));
  const eligible = active.tasks.filter((t) => t.text !== edited.text && t.level >= board[actor.step].level);
  if (eligible.length) {
    assert.ok(eligible.some((t) => t.text === selection.task.text));
    assert.equal(selection.deckName, restored.match.deck.name);
    assert.deepEqual(drawnTexts, [edited.text, selection.task.text]);
  } else {
    assert.equal(phase, 'empty');
    assert.deepEqual(drawnTexts, [edited.text]);
  }
  saveLocal(db, restored);
  assert.deepEqual(loadLocal(db), restored);
  assert.equal(db.getItem('couples-ludo:v4'), saved);
});

test('old classic IDs never reappear in the playable library; personal changes survive in the archive', () => {
  const db = store();
  for (const id of ['sweet', 'classic-sweet']) {
    const saved = { ...pack, id, tasks: ['给对方捏捏肩膀或按按头2分钟', '我编辑的原文'] };
    db.setItem('couples-ludo:v3', JSON.stringify({ themeId: id, themes: [saved] }));
    const migrated = loadLocal(db);
    assert.equal(migrated.themeId, 'spiral-mix');
    assert.ok(!migrated.themes.some(t => t.id === id));
    assert.deepEqual(migrated.referenceEdits.find(t => t.id === id).tasks, ['我编辑的原文']);
    assert.throws(() => validateDeck({ ...pack, id }), /经典主题已移除/);
  }
  const data = loadLocal(db);
  saveLocal(db, data);
  assert.deepEqual(loadLocal(db), data);
});

test('refresh keeps a spent task through a higher-level draw and a turn change', () => {
  const db = store();
  const data = loadLocal(db);
  const tasks = [1, 4].map((level) => ({ kind: 'interaction', participants: 1, level, text: '本局题 ' + level }));
  const match = newMatch(data.drafts, { ...pack, tasks });
  const { deck } = match;
  function reload(game) {
    saveLocal(db, { ...data, match: { game, deck } });
    const resumed = loadLocal(db).match?.game;
    assert.deepEqual(resumed, game);
    return resumed;
  }
  function landOnL1(game) {
    const step = game.board.findIndex((t) => t.level === 1 && t.kind === 'interaction');
    const players = game.players.map(p => p.id === game.turnId
      ? { ...p, step: step - 1, ...(step === 1 ? { startReady: true } : {}) }
      : p);
    return advance({ ...game, players }, game.turnId, step === 1 ? { type: 'start' } : { type: 'roll' }, deck, () => 0);
  }
  let game = reload(landOnL1(match.game));
  assert.deepEqual(game.drawnTexts, [tasks[0].text]);
  game = reload(advance(game, game.turnId, { type: 'respond', accept: false }, deck));
  game = reload(advance(game, game.turnId, { type: 'forfeit', penalty: 'retreat' }, deck));
  game = reload(landOnL1(game));
  assert.equal(game.pending.level, 4);
  assert.deepEqual(game.drawnTexts, tasks.map(t => t.text));
  const next = reload(advance(game, game.turnId, { type: 'respond', accept: true }, deck));
  assert.notEqual(next.turnId, game.turnId);
});
