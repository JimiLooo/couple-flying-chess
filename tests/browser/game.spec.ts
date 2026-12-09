import { test, expect, type Page } from '@playwright/test';
import { PLAYABLE_THEMES } from '../../src/data/defaultThemes';

const pack = (id: string, task: string) => ({
  id,
  name: `${id}题包`,
  desc: '',
  audience: 'common',
  tasks: [
    { text: task, kind: 'interaction', level: 1, participants: task.includes('{女生') ? 3 : 2 },
  ],
});
const legacyKey = 'couples-ludo-game-state';
async function checkStart(clients: Page[]) {
  for (const p of clients) {
    await expect(p.getByRole('button', { name: /^(掷骰子|出发)$/ })).toBeVisible();
    await expect(p.getByTestId('task-card')).toHaveCount(0);
  }
}

test('同屏三人共用一个主题，从开局到首座获胜', async ({ page }) => {
  await page.addInitScript(
    ({ key, custom, editedDefault }) => {
      Math.random = () => 0;
      if (!localStorage.getItem(key)) {
        localStorage.setItem(key, JSON.stringify({
          themeId: custom.id,
          rules: { drink: false, maxLevel: 5 },
          themes: [custom, editedDefault],
        }));
      }
    },
    {
      key: 'couples-ludo:v5',
      custom: pack('家庭', '上次选择的题包'),
      editedDefault: { ...pack(PLAYABLE_THEMES[0].id, '击掌'), name: PLAYABLE_THEMES[0].name,
        tasks: [1, 2, 3, 4, 5].flatMap(level => Array.from({ length: 9 }, (_, i) => ({
          kind: 'interaction', level, participants: 2, text: `击掌 L${level} 第${i + 1}题`,
        }))) },
    }
  );
  await page.goto('/');
  await page.getByRole('button', { name: '同屏玩', exact: true }).click();
  await expect(page.getByRole('group', { name: '性别' })).toHaveCount(3);
  await expect(page.getByRole('button', { name: /添加玩家|移除座位/ })).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await page.getByLabel('昵称', { exact: true }).first().fill('树莓');
  await page.getByRole('button', { name: '开始游戏', exact: true }).click();
  await expect(page.getByText('初始饮酒提示：一杯酒四口。')).toBeVisible();
  const roll = page.getByRole('button', { name: /^(掷骰子|出发)$/ });
  await expect(page.locator('.board-grid .drink')).toHaveCount(7);
  await expect(page.getByRole('button', { name: /第 48 格，终点挑战，互动，L5/ })).toBeVisible();
  await checkStart([page]);
  await expect(roll).toBeEnabled();
  await page.getByRole('button', { name: /第 0 格/ }).click();
  await expect(page.locator('.tile-detail')).toContainText('树莓');
  await page.getByRole('button', { name: '收起' }).click();
  await page.evaluate(() => {
    Math.random = () => 0.99;
  });
  let choseOccupant = false;
  const drawn = new Set<string>();
  const positions = new Map<string, number>();
  for (let turn = 1; turn <= 40; turn++) {
    const heading = await page.getByRole('heading', { level: 1 }).innerText();
    const actorName = heading.replace(/ 的回合$/, '');
    const action = roll.first();
    const actionLabel = await action.getAttribute('aria-label');
    const starting = actionLabel !== '掷骰子';
    const from = positions.get(actorName) ?? 0;
    await action.click();
    await expect(page.getByTestId('roll-number')).toHaveCount(1);
    await expect(page.getByTestId('roll-number')).toHaveAttribute('data-sequence', String(turn));
    if (!starting && from === 0) continue;
    const step = starting ? 1 : 48 - Math.abs(48 - (from + 6));
    positions.set(actorName, step);
    const landing = page.getByRole('button', { name: new RegExp(`^第 ${step} 格，.*${actorName}`) });
    if (await landing.evaluate(tile => tile.classList.contains('blank'))) {
      await expect(page.getByTestId('task-card')).toHaveCount(0);
      continue;
    }
    if (await landing.evaluate(tile => tile.classList.contains('drink'))) {
      await expect(page.getByTestId('landing-rule')).toContainText('喝半杯酒，不能拒绝。');
      await expect(page.getByTestId('task-card')).toHaveCount(0);
      await page.getByRole('button', { name: '喝半杯酒', exact: true }).click();
      continue;
    }
    await expect(page.locator('.target-list, [data-testid="task-card"]')).toBeVisible();
    const targets = page.locator('.target-list button');
    if (await targets.count()) {
      if (await page.getByRole('heading', { name: '选择同格搭档' }).count()) choseOccupant = true;
      await targets.last().click();
    }
    const text = await page.getByTestId('task-text').innerText();
    expect(text).toMatch(/^击掌 L[1-5] 第/);
    expect(drawn.has(text)).toBe(false);
    drawn.add(text);
    if (step < 48) await page.getByRole('button', { name: '完成任务' }).click();
    else break;
  }
  expect(choseOccupant).toBe(true);
  await expect(page.getByRole('heading', { name: '终点挑战' })).toBeVisible();
  await expect(page.getByTestId('task-text')).toHaveText(/^击掌 L5/);
  await expect(page.getByRole('button', { name: '完成终点挑战' })).toBeEnabled();
  await expect(page.getByRole('button', { name: '放弃终点挑战' })).toHaveCount(0);
  await page.getByRole('button', { name: '完成终点挑战' }).click();
  const win = page.getByRole('dialog', { name: '树莓 获胜' });
  await expect(win).toBeVisible();
  await win.getByRole('button', { name: '再来一局' }).click();
  await expect(page.getByRole('heading', { name: '同屏玩家' })).toBeVisible();
  await expect(page.getByRole('combobox')).toHaveCount(0);
});

test('窄屏棋盘的底色表示等级，图标表示类型，同格棋子和空白落点都可辨认', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/');
  await page.getByRole('button', { name: '同屏玩' }).click();
  // Deterministic board with a reachable blank for the three-piece overlap check.
  await page.evaluate(() => {
    let seed = 9;
    Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  });
  await page.getByRole('button', { name: '开始游戏' }).click();
  const tiles = page.locator('.board-grid .tile');
  await expect(tiles.locator('svg')).toHaveCount(49);
  const icons = [];
  for (const kind of ['start', 'interaction', 'penalty', 'drink', 'blank', 'finish']) {
    const icon = page.locator(`.tile.${kind} svg`).first();
    await expect(icon).toBeVisible();
    icons.push(await icon.innerHTML());
  }
  expect(new Set(icons).size).toBe(6);
  const colors = new Set<string>();
  for (const level of [1, 2, 3, 4, 5]) {
    const levelColors = await page.locator(`.tile[data-level="${level}"]`).evaluateAll(
      cells => [...new Set(cells.map(cell => getComputedStyle(cell).backgroundColor))]);
    expect(levelColors).toHaveLength(1);
    colors.add(levelColors[0]);
  }
  expect(colors.size).toBe(5);
  for (const kind of ['drink', 'blank']) {
    const specials = page.locator(`.tile.${kind}`);
    await expect(specials.locator('.tile-level')).toHaveCount(0);
    const fills = await specials.evaluateAll(cells => [...new Set(cells.map(cell => getComputedStyle(cell).backgroundColor))]);
    expect(fills).toHaveLength(1);
    expect(colors.has(fills[0])).toBe(false);
    colors.add(fills[0]);
  }
  // Read the rendered fills and SVGs in screen order, independently of the board generator.
  const streak = await tiles.evaluateAll(cells => {
    const rows = Array.from({ length: 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
    const step = (cell: Element) => Number(cell.getAttribute('aria-label')!.match(/^第 (\d+) 格/)![1]);
    const route = [...cells].sort((a, b) => step(a) - step(b));
    for (const line of [route, ...rows, ...rows.map((_, i) => rows.map(row => row[i]))]) {
      for (let i = 2; i < line.length; i++) {
        const group = line.slice(i - 2, i + 1);
        if (new Set(group.map(cell => getComputedStyle(cell).backgroundColor)).size === 1 ||
            new Set(group.map(cell => cell.querySelector('svg')!.innerHTML)).size === 1) return group.map(step);
      }
    }
    return null;
  });
  expect(streak).toBeNull();
  await expect(page.getByLabel('格子类型').getByText('空白格')).toBeVisible();
  // All three start together. Each rolls onto the same reachable blank.
  const blank = page.locator('.tile.blank').filter({ has: page.locator('small', { hasText: /^[1-6]$/ }) }).first();
  const step = Number(await blank.locator('small').innerText());
  await page.evaluate(value => { Math.random = () => (value - 0.5) / 6; }, step);
  const roll = page.getByRole('button', { name: '掷骰子' });
  for (let turn = 1; turn <= 3; turn++) {
    await roll.click();
    await expect(page.getByTestId('roll-number')).toHaveAttribute('data-sequence', String(turn));
    await expect(page.getByRole('status')).toContainText('空白格');
    await expect(page.getByTestId('task-card')).toHaveCount(0);
    await expect(roll).toBeEnabled();
  }
  await expect(blank).toHaveAccessibleName(/妙，丽，慧/);
  const fits = await blank.evaluate(tile => {
    const icon = tile.querySelector('svg')!.getBoundingClientRect();
    const number = tile.querySelector('small')!.getBoundingClientRect();
    const pieces = tile.querySelector('.pieces')!.getBoundingClientRect();
    const bounds = tile.getBoundingClientRect();
    return icon.bottom <= pieces.top && number.bottom <= pieces.top && pieces.left >= bounds.left && pieces.right <= bounds.right;
  });
  expect(fits).toBe(true);
  await page.reload();
  await expect(blank).toHaveAccessibleName(/妙，丽，慧/);
  await expect(roll).toBeEnabled();
});

test('房主可编辑所有成员，三台手机自动同步资料并在同一局恢复任务', async ({
  page,
  browser,
  baseURL,
}) => {
  const guestContext = await browser.newContext({
    baseURL,
    viewport: { width: 375, height: 812 },
    reducedMotion: 'reduce',
  });
  const guest = await guestContext.newPage();
  const thirdContext = await browser.newContext({
    baseURL,
    reducedMotion: 'reduce',
    viewport: { width: 360, height: 800 },
  });
  const third = await thirdContext.newPage();
  const clients = [page, guest, third];
  const errors: string[] = [];
  const external: string[] = [];
  for (const [i, client] of clients.entries()) {
    client.on('pageerror', (e) => errors.push(e.message));
    // Interrupt the real room socket without closing the page, as when changing networks.
    await client.addInitScript(() => {
      const NativeSocket = window.WebSocket;
      window.WebSocket = class extends NativeSocket {
        constructor(url: string | URL, protocols?: string | string[]) {
          super(url, protocols);
          if (new URL(url).pathname === '/ws')
            window.addEventListener('break-room-connection', () => this.close(), { once: true });
        }
      };
    });
    await client.route(/^https?:/, (r) => {
      if (new URL(r.request().url()).origin !== baseURL) {
        external.push(r.request().url());
        return r.abort();
      }
      return r.continue();
    });
    await client.addInitScript(
      ({ key, p }) => {
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ themes: [p] }));
      },
      {
        key: legacyKey,
        p: pack(i ? 'guest' : 'host', i ? '击掌' : '{男生}出题，{女生1}猜，{女生2}计时。'),
      }
    );
  }
  try {
    await page.goto('/');
    await page.getByRole('button', { name: '创建房间', exact: true }).click();
    await expect(page.getByRole('heading', { name: '等候室' })).toBeVisible();
    const code = await page.getByTestId('room-code').innerText();
    expect(code).toMatch(/^\d{6}$/);
    await expect(page.getByLabel('邀请二维码')).toBeVisible();
    const name = (p: Page, index: number) => p.getByRole('region', { name: '座位 ' + index }).getByLabel('昵称', { exact: true });
    const guestName = guest.getByLabel('昵称', { exact: true });
    const start = page.getByRole('button', { name: '开始游戏', exact: true });
    await expect(start).toBeDisabled();
    await name(page, 1).fill('小林');
    const draftCode = code === '000000' ? '999999' : '000000';
    await guest.goto(`/?room=${draftCode}`);
    await expect(guest.getByLabel('房间号')).toHaveValue(draftCode);
    await expect(guestName).toHaveCount(0);
    await expect(guest.getByRole('radio')).toHaveCount(0);
    await expect(guest.getByLabel('从相册选择')).toHaveCount(0);
    await expect(guest.getByRole('combobox')).toHaveCount(0);
    await guest.getByRole('button', { name: '进入等候室' }).click();
    await expect(guest.getByRole('alert')).toContainText('房间不存在');
    await guest.getByLabel('房间号').fill(code);
    await guest.getByRole('button', { name: '进入等候室' }).click();
    await expect(guest).toHaveURL(new RegExp(`[?]room=${code}$`));
    await expect(guest.getByTestId('room-code')).toHaveText(code);
    await expect(page.getByLabel('昵称', { exact: true })).toHaveCount(2);
    await expect(guestName).toHaveCount(1);
    await expect(guest.getByText('小林', { exact: true })).toBeVisible();
    await guestName.fill('阿禾');
    await guest.getByRole('button', { name: '选择青蛙头像' }).click();
    await expect(name(page, 2)).toHaveValue('阿禾');
    await expect(page.getByRole('region', { name: '座位 2' }).getByRole('button', { name: '选择青蛙头像' })).toHaveAttribute('aria-pressed', 'true');
    await guest.reload();
    await expect(guestName).toHaveValue('阿禾');
    await expect(start).toBeDisabled();
    await third.goto('/?room=' + code);
    await third.getByRole('button', { name: '进入等候室' }).click();
    await expect(start).toBeEnabled();
    for (const client of clients) {
      await expect(client.getByRole('radio')).toHaveCount(0);
      await expect(client.getByRole('checkbox')).toHaveCount(0);
      await expect(client.getByRole('combobox', { name: '房间主题' })).toHaveCount(0);
      await expect(client.getByText('本局玩法', { exact: true })).toHaveCount(0);
      await expect(client.getByRole('button', { name: /准备|保存资料/ })).toHaveCount(0);
    }
    const photo = {
      name: 'avatar.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4l8AAAAASUVORK5CYII=',
        'base64'
      ),
    };
    // Start waits for a host-selected photo while the browser creates the thumbnail.
    await page.evaluate(() => {
      const decode = HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode = async function () {
        await new Promise<void>((done) => window.addEventListener('decode-avatar', () => done(), { once: true }));
        return decode.call(this);
      };
    });
    await page.getByRole('region', { name: '座位 2' }).getByLabel('从相册选择').setInputFiles(photo);
    await expect(start).toBeDisabled();
    await page.evaluate(() => window.dispatchEvent(new Event('decode-avatar')));
    for (const client of clients) {
      await expect(client.getByRole('region', { name: '座位 2' }).getByRole('img', { name: '自定义头像' })).toBeVisible();
    }
    await name(page, 2).fill('阿禾同学');
    await name(page, 3).fill('小雪');
    await start.click();
    await checkStart(clients);
    for (const client of clients) {
      const players = client.getByLabel('玩家顺序');
      for (const player of ['小林', '阿禾同学', '小雪']) await expect(players.getByText(player, { exact: true })).toBeVisible();
      await expect(players.getByRole('img', { name: '自定义头像' })).toHaveCount(1);
    }
    const heading = await page.getByRole('heading', { level: 1 }).innerText();
    const executor =
      clients[['小林', '阿禾同学', '小雪'].findIndex((name) => heading === `${name} 的回合`)];
    await executor.getByRole('button', { name: '掷骰子' }).click();
    for (const p of clients)
      await expect(p.getByTestId('roll-number')).toHaveAttribute('data-sequence', '1');
    await expect(guest.getByTestId('roll-number')).toHaveText(
      await page.getByTestId('roll-number').innerText()
    );
    const card = page.getByTestId('task-card');
    await expect(executor.locator('.target-list, [data-testid="task-card"]').first()).toBeVisible();
    const target = executor.locator('.target-list button').first();
    if (await target.count()) await target.click();
    await expect(card).toBeVisible();
    const text = await card.getByTestId('task-text').innerText();
    expect(text).not.toMatch(/[{}]/);
    for (const client of clients) await expect(client.getByTestId('task-text')).toHaveText(text);
    await expect(card).not.toContainText('host题包');
    for (const client of clients) await expect(client.getByRole('button', { name: /同意参与$|换一张/ })).toHaveCount(0);
    await expect(executor.getByRole('button', { name: '完成任务' })).toBeEnabled();
    const other = executor === page ? guest : page;
    await expect(other.getByRole('button', { name: '完成任务' })).toHaveCount(0);
    const seatBefore = await executor.evaluate(
      () => JSON.parse(sessionStorage.getItem('couples-ludo:seat')!).id
    );
    await executor.evaluate(() => window.dispatchEvent(new Event('break-room-connection')));
    await expect(other.getByRole('status')).toContainText('对局已暂停');
    await expect(executor.getByRole('button', { name: '完成任务' })).toBeEnabled();
    await expect(executor.getByTestId('task-text')).toHaveText(text);
    await executor.reload();
    await expect(executor.getByTestId('task-text')).toHaveText(text);
    expect(
      await executor.evaluate(() => JSON.parse(sessionStorage.getItem('couples-ludo:seat')!).id)
    ).toBe(seatBefore);
    await executor.getByRole('button', { name: '完成任务' }).click();
    await expect(other.getByTestId('task-card')).toHaveCount(0);
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
  } finally {
    await Promise.all([guestContext.close(), thirdContext.close()]);
  }
});

test('同屏只填玩家资料，用默认主题直接开新局或替换上局', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', async (dialog) => {
    dialogs.push(dialog.message());
    await dialog.dismiss();
  });
  await page.goto('/');
  await page.getByRole('button', { name: '我的题库' }).click();
  await expect(page.getByText('三圈进阶', { exact: true })).toBeVisible();
  await expect(page.getByText(/（原版）/)).toHaveCount(0);
  await expect(page.locator('.reference-library')).toHaveCount(0);
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await page.getByRole('button', { name: '同屏玩' }).click();
  const seats = page.getByRole('group', { name: '性别' });
  for (const [i, gender] of ['男', '女', '女'].entries())
    await expect(seats.nth(i).getByRole('radio', { name: gender, exact: true })).toBeChecked();
  await expect(page.getByText('一男两女，共用一台设备。')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(page.getByLabel('本局玩法')).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await seats.first().getByRole('radio', { name: '女', exact: true }).check();
  await expect(page.getByRole('button', { name: '开始游戏' })).toBeDisabled();
  await expect(page.getByRole('status')).toContainText('开局需要一男两女');
  await seats.last().getByRole('radio', { name: '男', exact: true }).check();
  const layout = () => page.locator('.board-grid .tile').evaluateAll((cells) => ({
    levels: cells.map((cell) => cell.getAttribute('data-level')),
    drinks: cells.flatMap((cell, i) => cell.classList.contains('drink') ? [i] : []),
    blanks: cells.flatMap((cell, i) => cell.classList.contains('blank') ? [i] : []),
  }));
  await page.evaluate(() => { Math.random = () => 0; });
  await page.getByRole('button', { name: '开始游戏' }).click();
  await expect(page.getByText('同屏对局 · 3 人')).toBeVisible();
  const firstBoard = await layout();
  expect(firstBoard.levels).toHaveLength(49);
  expect(firstBoard.drinks).toHaveLength(7);
  expect(firstBoard.blanks).toHaveLength(3);
  await page.reload();
  await expect(page.getByText('同屏对局 · 3 人')).toBeVisible();
  await checkStart([page]);
  expect(await layout()).toEqual(firstBoard);
  await page.evaluate(() => { Math.random = () => 0; });
  await page.getByRole('button', { name: '掷骰子' }).click();
  await expect(page.locator('.target-list, [data-testid="task-card"]')).toBeVisible();
  const partners = page.locator('.target-list button');
  if (await partners.count()) await partners.first().click();
  await expect(page.getByTestId('task-card')).toContainText(`来自${PLAYABLE_THEMES[0].name}`);
  await page.getByRole('button', { name: '完成任务' }).click();
  expect(await layout()).toEqual(firstBoard);
  await page.getByRole('button', { name: '返回大厅' }).click();
  await page.getByRole('button', { name: '同屏玩' }).click();
  await page.getByLabel('昵称', { exact: true }).first().fill('新玩家');
  await page.evaluate(() => { Math.random = () => 0.99; });
  await page.getByRole('button', { name: '开始游戏' }).click();
  await expect(page.getByText('同屏对局 · 3 人')).toBeVisible();
  await checkStart([page]);
  await expect(page.getByRole('button', { name: '掷骰子' })).toBeEnabled();
  await expect(page.getByLabel('玩家顺序')).toContainText('新玩家');
  const secondBoard = await layout();
  expect(secondBoard.levels).not.toEqual(firstBoard.levels);
  expect(secondBoard.drinks).toHaveLength(7);
  expect(secondBoard.blanks).toHaveLength(4);
  expect(secondBoard.drinks).not.toEqual(firstBoard.drinks);
  expect(dialogs).toEqual([]);
});

test('接任房主后可以编辑其他成员，刷新后资料仍同步', async ({ page: host, browser, baseURL }) => {
  const contexts = await Promise.all([1, 2].map(() => browser.newContext({ baseURL })));
  try {
    const [successor, member] = await Promise.all(contexts.map((c) => c.newPage()));
    await host.goto('/');
    await host.getByRole('button', { name: '创建房间' }).click();
    const code = await host.getByTestId('room-code').innerText();
    for (const guest of [successor, member]) {
      await guest.goto('/?room=' + code);
      await guest.getByRole('button', { name: '进入等候室' }).click();
      await expect(guest.getByTestId('room-code')).toHaveText(code);
    }
    await successor.getByLabel('昵称', { exact: true }).fill('小夏');
    await successor.getByRole('button', { name: '选择青蛙头像' }).click();
    await host.getByRole('button', { name: '离开房间' }).click();
    const names = successor.getByLabel('昵称', { exact: true });
    await expect(names).toHaveCount(2);
    await expect(names.first()).toHaveValue('小夏');
    await expect(successor.getByRole('region', { name: '座位 1' }).getByRole('button', { name: '选择青蛙头像' })).toHaveAttribute('aria-pressed', 'true');
    await names.last().fill('小冬');
    await expect(member.getByLabel('昵称', { exact: true })).toHaveValue('小冬');
    await member.reload();
    await expect(member.getByLabel('昵称', { exact: true })).toHaveValue('小冬');
    await expect(member.getByRole('button', { name: '开始游戏' })).toHaveCount(0);
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});

test('三个手机使用默认主题并看到同一张任务卡', async ({ page: host, browser, baseURL }) => {
  const guests = await Promise.all(
    [0, 1].map(() =>
      browser.newContext({
        baseURL,
        viewport: { width: 360, height: 800 },
        reducedMotion: 'reduce',
      })
    )
  );
  try {
    const clients = [host, ...(await Promise.all(guests.map((context) => context.newPage())))];
    const names = ['妙', '丽', '慧'];
    await host.goto('/');
    await host.getByRole('button', { name: '创建房间' }).click();
    const code = await host.getByTestId('room-code').innerText();
    for (const guest of clients.slice(1)) {
      await guest.goto('/?room=' + code);
      await guest.getByRole('button', { name: '进入等候室' }).click();
      await expect(guest.getByTestId('room-code')).toHaveText(code);
    }
    await host.getByRole('button', { name: '开始游戏' }).click();
    for (const client of clients)
      await expect(client.getByRole('button', { name: '掷骰子' })).toBeVisible();
    await checkStart(clients);
    for (let turn = 1; turn <= 30; turn++) {
      const turnName = await host.getByRole('heading', { level: 1 }).innerText();
      const acting = clients[names.findIndex((name) => turnName === name + ' 的回合')];
      await acting.getByRole('button', { name: '掷骰子' }).click();
      for (const client of clients)
        await expect(client.getByTestId('roll-number')).toHaveAttribute(
          'data-sequence',
          String(turn)
        );
      const targets = acting.locator('.target-list button');
      if (await targets.count()) {
        await targets.first().click();
        await expect(host.getByTestId('task-text')).toBeVisible();
      }
      if (await host.getByTestId('task-text').count()) break;
    }
    const text = await host.getByTestId('task-text').innerText();
    const turnName = (await host.getByRole('heading', { level: 1 }).innerText()).replace(' 的回合', '');
    const otherWoman = names.slice(1).find((name) => name !== turnName)!;
    const roles: Record<string, string> = { 男生: names[0], 女生1: turnName, 女生2: otherWoman };
    expect(PLAYABLE_THEMES[0].tasks.filter((t) => t.main === (turnName === names[0] ? 'male' : 'female1'))
      .map((t) => t.text.replace(/\{(男生|女生[12])\}/g, (_, key: string) => roles[key]))).toContain(text);
    await expect(host.getByTestId('task-card')).toContainText(`来自${PLAYABLE_THEMES[0].name}`);
    for (const client of clients) await expect(client.getByTestId('task-text')).toHaveText(text);
    for (const client of clients) await expect(client.getByRole('button', { name: /同意参与$|换一张/ })).toHaveCount(0);
    expect(
      (
        await Promise.all(clients.map((p) => p.getByRole('button', { name: '完成任务' }).count()))
      ).reduce((n, m) => n + m, 0)
    ).toBe(1);
  } finally {
    await Promise.all(guests.map((context) => context.close()));
  }
});

test('题卡作者可以直接导入三人 JSON，旧角色拼写会指出具体卡号', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '我的题库' }).click();
  await page.getByRole('button', { name: '新建主题' }).click();
  await page.getByPlaceholder('例如：甜蜜互动').fill('试题');
  await page.getByRole('button', { name: '创建并编辑' }).click();
  await page.getByRole('button', { name: 'AI 导入任务卡' }).click();
  const input = page.locator('textarea:not([readonly])');
  const entry = (text: string) => ({ text, kind: 'interaction', level: 2, participants: 3 });
  await input.fill(JSON.stringify({ tasks: [entry('一起击掌'), entry('{未知}猜')] }));
  await page.getByRole('button', { name: '导入', exact: true }).click();
  await expect(page.getByText(/第 2 张卡格式有误/)).toBeVisible();
  const task = '{女生1}出题，{男生}猜，{女生2}计时。';
  await input.fill(JSON.stringify({ tasks: [entry(task), { ...entry('一起击掌'), kind: 'adult' }] }));
  await page.getByRole('button', { name: '导入', exact: true }).click();
  await expect(page.getByText(task, { exact: false }).last()).toBeVisible();
  await page.getByRole('button', { name: '编辑第 2 张卡' }).click();
  const kind = page.getByRole('combobox', { name: '类型', exact: true });
  await expect(kind).toHaveValue('interaction');
  await expect(kind.locator('option')).toHaveText(['互动', '喝酒格', '趣味惩罚']);
  await kind.selectOption('penalty');
  await page.getByLabel('参与人数').selectOption('1');
  await page.getByLabel('任务内容').fill('模仿猫叫');
  await page.getByRole('button', { name: '保存卡片' }).click();
  await expect(page.getByText('趣味惩罚 · L2 · 1 人')).toBeVisible();
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.getByRole('button', { name: '返回', exact: true }).click();
  await page.getByRole('button', { name: '创建房间' }).click();
  await expect(page.getByTestId('room-code')).toBeVisible();
  await expect(page.getByRole('combobox', { name: '房间主题' })).toHaveCount(0);
});

test('玩法说明与联机等候室使用同一个默认主题', async ({ page }) => {
  await page.goto('/');
  await page.getByText('玩法说明', { exact: true }).click();
  const rules = page.locator('.rulebook');
  await expect(rules).toContainText(PLAYABLE_THEMES[0].name);
  await expect(rules).toContainText('三人在线');
  await expect(rules).not.toContainText('勾选');
  await page.getByRole('button', { name: '创建房间' }).click();
  await expect(page.getByRole('heading', { name: '房间成员' })).toBeVisible();
  await expect(page.getByLabel('本局格子分布')).toHaveCount(0);
});
