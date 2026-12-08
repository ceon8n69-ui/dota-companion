import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const SHOTS = path.join(ROOT, 'test-results/screens');
let userData: string;

async function launch(): Promise<{ app: ElectronApplication; win: Page; errors: string[] }> {
  const app = await electron.launch({
    args: [ROOT, '--no-sandbox'],
    env: { ...process.env, NODE_ENV: 'test', APP_USER_DATA: userData },
  });
  const win = await app.firstWindow();
  const errors: string[] = [];
  win.on('pageerror', (e) => errors.push(e.message));
  win.on('console', (m) => {
    // Missing images are expected offline (they fall back to placeholders).
    if (m.type() === 'error' && !/Failed to load resource|dc-asset/.test(m.text())) errors.push(m.text());
  });
  await win.setViewportSize({ width: 1440, height: 900 });
  await win.waitForLoadState('domcontentloaded');
  return { app, win, errors };
}

const shot = (win: Page, name: string) => win.screenshot({ path: path.join(SHOTS, `${name}.png`) });
const nav = (win: Page, name: string) => win.getByRole('navigation', { name: 'Разделы' }).getByRole('link', { name });
async function openTab(win: Page, name: RegExp) {
  const tab = win.getByRole('tab', { name });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

test.beforeAll(() => fs.mkdirSync(SHOTS, { recursive: true }));
test.beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-e2e-'));
});
test.afterEach(() => fs.rmSync(userData, { recursive: true, force: true }));

test('every section opens without errors and works offline from the seed', async () => {
  const { app, win, errors } = await launch();
  await expect(win.getByRole('heading', { name: 'Главная' })).toBeVisible();
  await expect(win.getByText(/Данные патча 7\.\d+/)).toBeVisible();
  await expect(win.getByRole('region', { name: 'Новое в каталоге' }).getByRole('button').first()).toBeVisible();
  await shot(win, '01-dashboard');

  for (const [link, heading] of [
    ['Skin Studio', 'Skin Studio'],
    ['Герои и предметы', 'Герои и предметы'],
    ['Draft Analyzer', 'Draft Analyzer'],
    ['Build Assistant', 'Build Assistant'],
    ['Live Overlay', 'Live Overlay'],
    ['Аналитика', 'Аналитика'],
    ['История матчей', 'История матчей'],
    ['Настройки', 'Настройки'],
  ]) {
    await nav(win, link).click();
    await expect(win.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
  }
  await shot(win, '02-settings');
  expect(errors).toEqual([]);
  await app.close();
});

test('catalog filters, item details and favorites', async () => {
  const { app, win, errors } = await launch();
  await nav(win, 'Skin Studio').click();
  const grid = win.getByTestId('cosmetic-grid');
  await expect(grid.getByRole('button').first()).toBeVisible();
  await shot(win, '03-catalog');

  await win.getByLabel('Герой').selectOption({ label: 'Phantom Assassin' });
  await win.getByRole('button', { name: 'Arcana', exact: true }).click();
  await expect(grid.getByRole('button', { name: /^Manifold Paradox,/ })).toBeVisible();
  await win.getByRole('button', { name: 'Arcana', exact: true }).click();
  await win.getByLabel('Слот').selectOption('weapon');
  await win.getByLabel('Поиск по названию').fill('Manifold');
  await grid.getByRole('button', { name: /^Manifold Paradox,/ }).click();

  const sheet = win.getByRole('dialog');
  await expect(sheet.getByText('Arcana')).toBeVisible();
  await sheet.getByRole('button', { name: 'В избранное' }).click();
  await expect(sheet.getByRole('button', { name: 'Убрать из избранного' })).toBeVisible();
  await shot(win, '04-item-sheet');
  await win.keyboard.press('Escape');

  await win.getByRole('button', { name: 'Сбросить фильтры' }).click();
  await win.getByRole('button', { name: 'Избранное' }).click();
  await expect(grid.getByRole('button')).toHaveCount(1);
  expect(errors).toEqual([]);
  await app.close();
});

test('builder: mix items, catch conflicts, save, survive restart', async () => {
  let { app, win, errors } = await launch();
  await nav(win, 'Skin Studio').click();
  await openTab(win, /Конструктор/);
  await expect(win.getByText('Выберите героя', { exact: true }).first()).toBeAttached();
  await win.getByLabel('Герой').selectOption({ label: 'Phantom Assassin' });
  await expect(win.getByTestId('loadout-board')).toBeVisible();

  // Official set fills slots, then replace the weapon with an item from another set.
  const official = win.getByLabel('Официальный комплект');
  await official.selectOption({ index: 1 });
  const picker = win.getByRole('region', { name: 'Выбор предмета для слота' });
  await picker.getByRole('button', { name: 'Оружие', exact: true }).click();
  await picker.getByLabel('Поиск предмета для слота').fill('Manifold');
  await picker.getByTestId('slot-candidates').getByRole('button', { name: /Manifold Paradox/ }).click();
  await expect(win.getByTestId('loadout-board').getByRole('button', { name: /Оружие: Manifold Paradox/ })).toBeVisible();

  await win.getByLabel('Название комплекта').fill('E2E Ночной убийца');
  await win.getByRole('button', { name: 'Сохранить комплект' }).click();
  await expect(win.getByRole('status').filter({ hasText: 'Комплект сохранён' })).toBeVisible();
  await shot(win, '05-builder');
  expect(errors).toEqual([]);
  await app.close();

  ({ app, win, errors } = await launch());
  await nav(win, 'Skin Studio').click();
  await openTab(win, /Мои комплекты/);
  await expect(win.getByRole('heading', { name: 'E2E Ночной убийца' })).toBeVisible();
  await win.getByRole('button', { name: 'Копировать' }).click();
  await expect(win.getByRole('heading', { name: 'E2E Ночной убийца (копия)' })).toBeVisible();
  for (const box of await win.getByRole('checkbox', { name: 'Сравнить' }).all()) await box.check();
  await expect(win.getByRole('region', { name: 'Сравнение комплектов' })).toBeVisible();
  await shot(win, '06-my-sets');
  expect(errors).toEqual([]);
  await app.close();
});

test('persona conflicts are blocked', async () => {
  const { app, win } = await launch();
  await nav(win, 'Skin Studio').click();
  await openTab(win, /Конструктор/);
  await expect(win.getByText('Выберите героя', { exact: true }).first()).toBeAttached();
  await win.getByLabel('Герой').selectOption({ label: 'Invoker' });
  const picker = win.getByRole('region', { name: 'Выбор предмета для слота' });
  await picker.getByRole('button', { name: 'Голова', exact: true }).click();
  await picker.getByTestId('slot-candidates').getByRole('button').first().click();
  await picker.getByRole('button', { name: 'Персона', exact: true }).click();
  await picker.getByTestId('slot-candidates').getByRole('button', { name: /Acolyte of the Lost Arts/ }).click();
  await expect(win.getByRole('list', { name: 'Проверка совместимости' })).toContainText('конфликтует');
  await expect(win.getByRole('button', { name: 'Сохранить комплект' })).toBeDisabled();
  await shot(win, '07-persona-conflict');
  await app.close();
});

test('hero reference', async () => {
  const { app, win, errors } = await launch();
  await nav(win, 'Герои и предметы').click();
  await win.getByLabel('Поиск').fill('Phantom Assassin');
  await win.getByRole('link', { name: /Phantom Assassin/ }).click();
  await expect(win.getByRole('heading', { name: 'Phantom Assassin', level: 1 })).toBeVisible();
  await expect(win.getByRole('heading', { name: 'Таланты' })).toBeVisible();
  await shot(win, '08-hero');
  await nav(win, 'Герои и предметы').click();
  await win.getByRole('tab', { name: 'Предметы' }).click();
  await expect(win.getByRole('heading', { name: 'Black King Bar' })).toBeVisible();
  expect(errors).toEqual([]);
  await app.close();
});

test('3D viewer: import models, render hero with items, compare, detach', async () => {
  const { app, win, errors } = await launch();
  // Without models the viewer explains how to connect them.
  await nav(win, 'Skin Studio').click();
  await openTab(win, /Конструктор/);
  await expect(win.getByText('Выберите героя', { exact: true }).first()).toBeAttached();
  await win.getByLabel('Герой').selectOption({ label: 'Phantom Assassin' });
  await win.getByRole('radio', { name: '3D-модель' }).click();
  await expect(win.getByTestId('viewer-no-models')).toBeVisible();

  // Index the fixture library (same IPC the folder picker uses).
  const res = await win.evaluate((folder) => window.api.invoke('models.importFolder', folder), path.join(ROOT, 'tests/fixtures/models'));
  expect(res).toMatchObject({ matchedFiles: 4, heroesWithModel: 1 });
  await win.reload();
  await nav(win, 'Skin Studio').click();
  await openTab(win, /Конструктор/);
  await expect(win.getByText('Выберите героя', { exact: true }).first()).toBeAttached();
  await win.getByLabel('Герой').selectOption({ label: 'Phantom Assassin' });

  const viewer = win.getByTestId('hero-viewer');
  await expect(viewer.locator('canvas')).toBeVisible();
  await expect(viewer.getByLabel('Анимация')).toHaveValue('idle');

  const picker = win.getByRole('region', { name: 'Выбор предмета для слота' });
  await picker.getByRole('button', { name: 'Оружие', exact: true }).click();
  await picker.getByLabel('Поиск предмета для слота').fill('Manifold');
  await picker.getByTestId('slot-candidates').getByRole('button', { name: /Manifold Paradox/ }).click();
  await expect(viewer).not.toContainText('Manifold Paradox'); // arcana weapon has a model now, so it is not in the "missing" list

  // Canvas actually draws something (not a single flat colour).
  await win.waitForTimeout(1500);
  // A flat single-colour canvas compresses to a tiny PNG; a rendered model does not.
  const png = await viewer.locator('canvas').screenshot();
  expect(png.length).toBeGreaterThan(15_000);

  await viewer.getByLabel('Освещение').selectOption('sunset');
  await viewer.getByRole('button', { name: 'Сравнить со стандартным' }).click();
  await expect(viewer.locator('canvas')).toHaveCount(2);
  await win.waitForTimeout(2500);
  for (const c of await viewer.locator('canvas').all()) expect((await c.screenshot()).length).toBeGreaterThan(15_000);
  await shot(win, '09-viewer-compare');

  const [detached] = await Promise.all([app.waitForEvent('window'), viewer.getByRole('button', { name: 'Отдельное окно' }).click()]);
  await expect(detached.getByRole('heading', { name: /Phantom Assassin/ })).toBeVisible();
  await expect(detached.getByTestId('hero-viewer').locator('canvas')).toBeVisible();
  expect(errors).toEqual([]);
  await app.close();
});

test('draft analyzer: sync statistics from (mock) OpenDota, analyse picks, explain', async () => {
  // Local stand-in for the OpenDota Explorer that serves a real one-day sample.
  const http = await import('node:http');
  const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/draft/divine-day.json'), 'utf8'));
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    const sql = decodeURIComponent((req.url ?? '').split('sql=')[1] ?? '');
    let rows: unknown[];
    if (sql.includes('player_matches')) rows = [{ hero: 14, pos: 4, games: 40 }, { hero: 44, pos: 1, games: 30 }];
    else if (sql.includes('unnest(r) y WHERE x < y')) rows = fixture.synergy.map(([a, b, games, w]: number[]) => ({ a, b, games, a_wins: w }));
    else if (sql.includes('unnest(d) y')) rows = fixture.matchups.map(([a, b, games, w]: number[]) => ({ a, b, games, a_wins: w }));
    else rows = fixture.heroes.map(([hero, games, wins]: number[]) => ({ hero, games, wins }));
    res.writeHead(200, { 'content-type': 'application/json', 'x-rate-limit-remaining-day': '2500' });
    res.end(JSON.stringify({ rows, err: null }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as { port: number }).port;

  const app = await electron.launch({
    args: [ROOT, '--no-sandbox'],
    env: { ...process.env, NODE_ENV: 'test', APP_USER_DATA: userData, OPENDOTA_BASE: `http://127.0.0.1:${port}/api`, OPENDOTA_DELAY_MS: '0' },
  });
  const win = await app.firstWindow();
  const errors: string[] = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.setViewportSize({ width: 1440, height: 900 });
  await nav(win, 'Draft Analyzer').click();
  await win.getByLabel('Ранг').selectOption('divine_immortal');
  await expect(win.getByText('Нет статистики для этого ранга')).toBeVisible();
  await win.getByRole('button', { name: 'Загрузить статистику' }).click();
  await expect(win.getByRole('heading', { name: 'Кого взять' })).toBeVisible({ timeout: 60_000 });
  expect(requests).toBeGreaterThan(3);

  const pool = win.getByTestId('hero-pool');
  for (const h of ['Pudge', 'Lion']) await pool.getByRole('button', { name: h, exact: true }).click();
  await win.getByRole('button', { name: /^Тьма 1/ }).click();
  for (const h of ['Rubick', 'Windranger']) await pool.getByRole('button', { name: h, exact: true }).click();
  await win.getByRole('button', { name: 'Отметить как моего героя' }).first().click();

  const analysis = win.getByRole('region', { name: 'Анализ драфта' });
  await expect(analysis.getByLabel('Оценка шансов')).toBeVisible();
  await expect(analysis.getByRole('region', { name: 'Угрозы' })).toContainText('Pudge против Rubick');
  const first = analysis.getByRole('region', { name: 'Рекомендации' }).getByRole('listitem').first();
  await first.getByRole('button').click();
  await expect(first).toContainText('побед в');
  await shot(win, '10-draft');

  // Statistics are stored locally: a restart works without the API.
  await app.close();
  server.close();
  const again = await launch();
  await nav(again.win, 'Draft Analyzer').click();
  await expect(again.win.getByRole('heading', { name: 'Кого взять' })).toBeVisible();
  expect(errors).toEqual([]);
  await again.app.close();
});

test('build assistant: popular build, counter items with reasons, skills and talents', async () => {
  const http = await import('node:http');
  const fx = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/builds/pa.json'), 'utf8'));
  const server = http.createServer((req, res) => {
    const url = req.url ?? '';
    let body: unknown;
    if (url.includes('/scenarios/itemTimings')) {
      body = fx.timings.map(([item, time, games, wins]: [string, number, number, number]) => ({ hero_id: 44, item, time, games: String(games), wins: String(wins) }));
    } else {
      const sql = decodeURIComponent(url.split('sql=')[1] ?? '');
      const rows = sql.includes('purchase_log')
        ? fx.pro.map((g: { w: number; s: number[]; p: Array<[string, number]> }) => ({ skills: g.s, purchases: g.p.map(([key, time]) => ({ key, time })), win: !!g.w }))
        : [];
      body = { rows, err: null };
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as { port: number }).port;
  const app = await electron.launch({
    args: [ROOT, '--no-sandbox'],
    env: { ...process.env, NODE_ENV: 'test', APP_USER_DATA: userData, OPENDOTA_BASE: `http://127.0.0.1:${port}/api` },
  });
  const win = await app.firstWindow();
  const errors: string[] = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.setViewportSize({ width: 1440, height: 900 });
  await nav(win, 'Build Assistant').click();
  await win.getByLabel('Герой').selectOption({ label: 'Phantom Assassin' });
  await win.getByLabel('Позиция').selectOption('1');
  for (const enemy of ['Lion', 'Riki', 'Phantom Lancer']) await win.getByLabel('Добавить соперника').selectOption({ label: enemy });

  const build = win.getByRole('region', { name: 'Сборка' });
  await expect(build.getByText('Battle Fury', { exact: true })).toBeVisible();
  await expect(build.getByText('Black King Bar', { exact: true })).toBeVisible();
  const counter = win.getByRole('region', { name: 'Против драфта' });
  await expect(counter).toContainText('Lion');
  await expect(counter).toContainText('Riki');
  await expect(win.getByRole('region', { name: 'Прокачка' }).getByRole('listitem').first()).toContainText('ур. 1');
  await expect(win.getByRole('region', { name: 'Порядок покупки' }).getByRole('listitem').first()).toBeVisible();
  await shot(win, '11-builds');

  // Cached: works after the API is gone.
  await app.close();
  server.close();
  const again = await launch();
  await nav(again.win, 'Build Assistant').click();
  await again.win.getByLabel('Герой').selectOption({ label: 'Phantom Assassin' });
  await expect(again.win.getByRole('region', { name: 'Сборка' }).getByText('Battle Fury', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
  await again.app.close();
});

test('live overlay: install GSI config, receive game state, show overlay, fill draft', async () => {
  const dota = fs.mkdtempSync(path.join(os.tmpdir(), 'dota 2 beta-'));
  fs.mkdirSync(path.join(dota, 'game', 'dota', 'cfg'), { recursive: true });
  const port = 3900 + Math.floor(Math.random() * 500);
  const app = await electron.launch({
    args: [ROOT, '--no-sandbox'],
    env: { ...process.env, NODE_ENV: 'test', APP_USER_DATA: userData, DOTA_PATH: dota, GSI_PORT: String(port) },
  });
  const win = await app.firstWindow();
  const errors: string[] = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.setViewportSize({ width: 1440, height: 900 });
  await nav(win, 'Live Overlay').click();
  await expect(win.getByRole('heading', { name: 'Live Overlay', level: 1 })).toBeVisible();
  await win.getByRole('button', { name: 'Установить файл' }).click();
  const cfgFile = path.join(dota, 'game', 'dota', 'cfg', 'gamestate_integration', 'gamestate_integration_dotacompanion.cfg');
  await expect.poll(() => fs.existsSync(cfgFile)).toBe(true);
  const cfg = fs.readFileSync(cfgFile, 'utf8');
  expect(cfg).toContain(`http://127.0.0.1:${port}/`);
  const token = /"token"\s+"([a-f0-9]+)"/.exec(cfg)![1];

  // Packets with a wrong token are ignored; the right one is accepted — exactly what Dota sends.
  const packet = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/gsi-playing.json'), 'utf8'));
  const post = (body: unknown) => fetch(`http://127.0.0.1:${port}/`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  await expect(win.getByRole('region', { name: 'Подключение' })).toContainText(`Установлен: ${dota}`);
  await post({ ...packet, auth: { token: 'wrong' } });
  await expect(win.getByRole('region', { name: 'Подключение' }).getByText('со старым ключом')).toBeVisible({ timeout: 8000 });
  // A leftover file of another tool sends to the same port: the app names it and can switch it off.
  const foreign = path.join(dota, 'game', 'dota', 'cfg', 'gamestate_integration', 'gamestate_integration_old.cfg');
  fs.writeFileSync(foreign, `"old"\n{\n\t"uri" "http://127.0.0.1:${port}/"\n\t"auth"\n\t{\n\t\t"token" "wrong"\n\t}\n}\n`);
  const conn = win.getByRole('region', { name: 'Подключение' });
  await expect(conn).toContainText('Мешает файл gamestate_integration_old.cfg', { timeout: 8000 });
  await conn.getByRole('button', { name: 'Отключить его' }).click();
  await expect.poll(() => fs.existsSync(`${foreign}.disabled`)).toBe(true);
  // Reinstalling gives visible feedback.
  await conn.getByRole('button', { name: 'Переустановить файл' }).click();
  await expect(conn).toContainText('Файл записан в');
  await expect(win.getByText('Данные от Dota 2 поступают')).toHaveCount(0);
  await post({ ...packet, auth: { token } });
  await expect(win.getByText('Данные от Dota 2 поступают')).toBeVisible();
  const game = win.getByRole('region', { name: 'Текущая игра' });
  await expect(game).toContainText('Phantom Assassin');
  await expect(game).toContainText('Силы Тьмы');
  await expect(game).toContainText('4 / 1 / 3');
  await shot(win, '12-live-setup');

  // The overlay opens by itself once the game is detected (auto-show is on by default).
  await expect.poll(() => app.windows().length).toBe(2);
  const overlay = app.windows().find((w) => w.url().includes('overlay-window'))!;
  await expect(win.getByRole('button', { name: 'Скрыть оверлей' })).toBeVisible();
  // In a match the overlay shows only coach tips by default and never takes clicks.
  await expect(overlay.getByTestId('overlay')).toHaveAttribute('data-view', 'tips');
  await expect(overlay.getByRole('region', { name: 'Кратко' })).toHaveCount(0);
  await win.getByLabel('Во время матча').selectOption('panel');
  await expect(overlay.getByRole('region', { name: 'Кратко' })).toContainText('Phantom Assassin');
  await expect(overlay.getByRole('region', { name: 'Кратко' })).toContainText('4/1/3');
  const alwaysOnTop = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('overlay-window'))?.isAlwaysOnTop());
  expect(alwaysOnTop).toBe(true);
  await overlay.getByRole('button', { name: 'Всё' }).click();
  await expect(overlay.getByRole('region', { name: 'Статистика' })).toBeVisible();
  await overlay.screenshot({ path: path.join(SHOTS, '13-overlay.png') });

  // The game's hero landed in the draft board on the right side.
  await nav(win, 'Draft Analyzer').click();
  await expect(win.getByRole('button', { name: /^Тьма 1: Phantom Assassin/ })).toBeVisible();
  await expect(win.getByRole('radio', { name: 'Силы Тьмы' })).toHaveAttribute('aria-checked', 'true');

  // Hide via the main window again
  await nav(win, 'Live Overlay').click();
  await win.getByRole('button', { name: 'Скрыть оверлей' }).click();
  await expect.poll(() => app.windows().length).toBe(1);
  expect(errors).toEqual([]);
  await app.close();
});

test('match history: import by SteamID, details, compare, analytics and AI Coach', async () => {
  // Local stand-in for OpenDota player endpoints, in the response shapes of the OpenDota API.
  const http = await import('node:http');
  const ACC = 22202;
  const T0 = Math.floor(Date.now() / 1000) - 40 * 86400;
  const heroesOf = (me: number) => ({
    '0': { account_id: ACC, hero_id: me },
    '1': { account_id: null, hero_id: 5 },
    '2': { account_id: null, hero_id: 2 },
    '3': { account_id: null, hero_id: 3 },
    '4': { account_id: null, hero_id: 4 },
    '128': { account_id: null, hero_id: 44 },
    '129': { account_id: null, hero_id: 6 },
    '130': { account_id: null, hero_id: 7 },
    '131': { account_id: null, hero_id: 8 },
    '132': { account_id: null, hero_id: 9 },
  });
  const rows = Array.from({ length: 30 }, (_, i) => {
    const am = i % 2 === 0;
    const win = am ? i % 10 !== 0 : i % 6 === 1;
    return {
      match_id: 8_000_000_000 + i,
      player_slot: 0,
      radiant_win: win,
      hero_id: am ? 1 : 26,
      start_time: T0 + i * 86400,
      duration: 2100 + i * 30,
      game_mode: 22,
      lobby_type: 7,
      kills: am ? 9 : 3,
      deaths: win ? 3 : 10,
      assists: am ? 6 : 14,
      gold_per_min: am ? 640 : 310,
      xp_per_min: am ? 700 : 420,
      last_hits: am ? 330 : 40,
      denies: 8,
      hero_damage: am ? 24000 : 11000,
      tower_damage: am ? 6000 : 300,
      hero_healing: 0,
      level: am ? 25 : 18,
      lane_role: am ? 1 : 3,
      is_roaming: false,
      party_size: 1,
      average_rank: 72,
      leaver_status: 0,
      item_0: am ? 145 : 1,
      item_1: am ? 63 : 36,
      item_2: am ? 147 : 0,
      item_3: am ? 139 : 0,
      item_4: 0,
      item_5: 0,
      item_neutral: 0,
      purchase: am ? { bfury: 1, manta: 1 } : null,
      purchase_time: am ? { bfury: win ? 840 : 1140, manta: 1300 } : null,
      heroes: heroesOf(am ? 1 : 26),
    };
  });
  const detail = (id: number) => {
    const r = rows.find((x) => x.match_id === id)!;
    const players = Object.entries(r.heroes).map(([slot, h]) => ({
      player_slot: Number(slot),
      account_id: h.account_id,
      personaname: h.account_id ? 'Tester' : undefined,
      hero_id: h.hero_id,
      kills: 4,
      deaths: 5,
      assists: 7,
      gold_per_min: 450,
      xp_per_min: 500,
      last_hits: 120,
      denies: 5,
      net_worth: 15000,
      hero_damage: 15000,
      item_0: 116,
      position_est: Number(slot) % 128 + 1,
      lane_role: 1,
      ...(Number(slot) === 0
        ? {
            gold_per_min: r.gold_per_min,
            kills: r.kills,
            deaths: r.deaths,
            assists: r.assists,
            item_0: r.item_0,
            item_1: r.item_1,
            purchase_log: [
              { time: -80, key: 'tango' },
              { time: 300, key: 'power_treads' },
              { time: 840, key: 'bfury' },
              { time: 1300, key: 'manta' },
            ],
            ability_upgrades_arr: [5003, 5004, 5003, 7314, 5003, 5006],
            benchmarks: { gold_per_min: { raw: r.gold_per_min, pct: 0.81 }, last_hits_per_min: { raw: 9, pct: 0.22 }, deaths_per_min: { raw: 0.1, pct: 0.6 } },
          }
        : {}),
    }));
    return { match_id: id, version: 22, radiant_win: r.radiant_win, duration: r.duration, start_time: r.start_time, radiant_score: 30, dire_score: 21, radiant_gold_adv: [0, 400, 900, -200, 1500, 4200], players };
  };
  const seen: string[] = [];
  const server = http.createServer((req, res) => {
    const url = req.url ?? '';
    seen.push(`${req.method} ${url.split('?')[0]}`);
    let body: unknown = null;
    if (req.method === 'POST' && url.startsWith('/api/request/')) body = { job: { jobId: 1 } };
    else if (url === `/api/players/${ACC}`) body = { profile: { account_id: ACC, personaname: 'Tester', avatarfull: null }, rank_tier: 72 };
    else if (url.startsWith(`/api/players/${ACC}/matches`)) body = rows;
    else if (url.startsWith('/api/matches/')) body = detail(Number(url.split('/').pop()));
    res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body ?? { error: 'not found' }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const port = (server.address() as { port: number }).port;

  const app = await electron.launch({
    args: [ROOT, '--no-sandbox'],
    env: { ...process.env, NODE_ENV: 'test', APP_USER_DATA: userData, OPENDOTA_BASE: `http://127.0.0.1:${port}/api`, OPENDOTA_DELAY_MS: '0', MATCH_DETAIL_LIMIT: '5' },
  });
  const win = await app.firstWindow();
  const errors: string[] = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.setViewportSize({ width: 1440, height: 900 });

  await nav(win, 'История матчей').click();
  await win.getByLabel('SteamID').fill('76561197960287930');
  await win.getByRole('button', { name: 'Импортировать матчи' }).click();
  await expect(win.getByRole('status').filter({ hasText: 'Получено' })).toHaveText('Получено 30 матчей, новых: 30, загружено деталей: 5.');
  await expect(win.getByRole('region', { name: 'Аккаунт' })).toContainText('Tester');
  await expect(win.getByRole('region', { name: 'Аккаунт' })).toContainText('Divine 2');
  await expect(win.getByTestId('match-row')).toHaveCount(30);
  expect(seen).toContain(`GET /api/players/${ACC}/matches`);
  await shot(win, '14-match-history');

  // Compare two matches
  await win.getByRole('checkbox', { name: `Сравнить матч ${8_000_000_029}` }).check();
  await win.getByRole('checkbox', { name: `Сравнить матч ${8_000_000_028}` }).check();
  await win.getByRole('button', { name: 'Сравнить' }).click();
  const cmp = win.getByRole('region', { name: 'Сравнение' });
  await expect(cmp).toContainText('GPM');
  await expect(cmp.getByRole('row', { name: /^GPM/ })).toHaveText('GPM310640+330');
  await shot(win, '15-compare');

  // Match details: newest AM match has full details loaded during import
  await nav(win, 'История матчей').click();
  await win.getByTestId('match-row').nth(1).click();
  await expect(win.getByRole('heading', { name: `Anti-Mage — матч ${8_000_000_028}`, level: 1 })).toBeVisible();
  await expect(win.getByRole('region', { name: 'Игроки' })).toContainText('Вы');
  await expect(win.getByRole('region', { name: 'Порядок покупок' }).getByRole('listitem')).toHaveCount(3); // tango is filtered out
  await expect(win.getByRole('region', { name: 'Прокачка' }).getByRole('listitem')).toHaveCount(6);
  await expect(win.getByRole('meter', { name: 'Золото в минуту' })).toHaveAttribute('aria-valuenow', '81');
  await expect(win.getByRole('region', { name: 'Итог' })).toContainText('Керри (1)');
  await shot(win, '16-match-detail');

  // An older match without details can load them on demand
  await nav(win, 'История матчей').click();
  await win.getByTestId('match-row').nth(20).click();
  await expect(win.getByText('Детали матча не загружены')).toBeVisible();
  await win.getByRole('button', { name: 'Загрузить детали' }).click();
  await expect(win.getByRole('region', { name: 'Игроки' })).toBeVisible();

  // Analytics
  await nav(win, 'Аналитика').click();
  await expect(win.getByRole('heading', { name: 'Аналитика', level: 1 })).toBeVisible();
  await expect(win.getByText('30 матчей', { exact: false }).first()).toBeVisible();
  await expect(win.locator('svg[aria-label^="Винрейт"]')).not.toHaveAttribute('viewBox', '0 0 640 180');
  await shot(win, '17-analytics');
  await openTab(win, /^Герои/);
  await expect(win.getByRole('region', { name: 'Статистика по героям' })).toContainText('Anti-Mage');
  await openTab(win, /^Сборки/);
  await expect(win.getByRole('region', { name: 'Эффективность предметов' })).toContainText('Battle Fury');
  await expect(win.getByRole('region', { name: 'Ваши сборки' })).toContainText('Anti-Mage');
  await openTab(win, /^AI Coach/);
  await expect(win.getByTestId('coach-finding').first()).toBeVisible();
  await expect(win.getByRole('heading', { name: 'Лучшие герои' })).toBeVisible();
  await expect(win.getByRole('region', { name: 'Рекомендации' }).getByRole('listitem').first()).toBeVisible();
  await shot(win, '18-coach');

  // Dashboard shows the last matches
  await nav(win, 'Главная').click();
  await expect(win.getByRole('region', { name: 'Последние матчи' }).getByRole('link', { name: /Anti-Mage|Lion/ })).toHaveCount(5);

  expect(errors).toEqual([]);
  await app.close();
  server.close();
});

test('icons: cosmetics and heroes come from the installed Dota 2 package', async () => {
  // Fake Dota 2 install: a real VPK v2 directory whose files are real Source 2 textures.
  const fx = path.join(ROOT, 'tests/fixtures/vtex');
  const files: Array<[string, Buffer]> = [
    ['panorama/images/econ/heroes/antimage/antimage_weapon_png.vtex_c', fs.readFileSync(path.join(fx, 'DXT5_announcer_axe_png.vtex_c'))],
    ['panorama/images/heroes/npc_dota_hero_antimage_png.vtex_c', fs.readFileSync(path.join(fx, 'BGRA8888_cancel_search_png.vtex_c'))],
  ];
  const dota = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-dota-'));
  const gameDir = path.join(dota, 'game', 'dota');
  fs.mkdirSync(gameDir, { recursive: true });
  const s = (x: string) => Buffer.from(`${x}\0`, 'latin1');
  const parts: Buffer[] = [s('vtex_c')];
  const data: Buffer[] = [];
  let offset = 0;
  for (const [file, body] of files) {
    const dir = file.slice(0, file.lastIndexOf('/'));
    const name = file.slice(dir.length + 1).replace(/\.vtex_c$/, '');
    const e = Buffer.alloc(18);
    e.writeUInt16LE(0x7fff, 6);
    e.writeUInt32LE(offset, 8);
    e.writeUInt32LE(body.length, 12);
    e.writeUInt16LE(0xffff, 16);
    parts.push(s(dir), s(name), e, s(''));
    data.push(body);
    offset += body.length;
  }
  parts.push(s(''), s(''));
  const tree = Buffer.concat(parts);
  const header = Buffer.alloc(28);
  header.writeUInt32LE(0x55aa1234, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(tree.length, 8);
  fs.writeFileSync(path.join(gameDir, 'pak01_dir.vpk'), Buffer.concat([header, tree, ...data]));

  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-icons-'));
  const app = await electron.launch({ args: [ROOT, '--no-sandbox'], env: { ...process.env, NODE_ENV: 'test', APP_USER_DATA: ud, DOTA_PATH: dota } });
  const win = await app.firstWindow();
  const errors: string[] = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.setViewportSize({ width: 1440, height: 900 });

  // Settings report what the installed game covers.
  await nav(win, 'Настройки').click();
  const icons = win.getByRole('region', { name: 'Иконки' });
  await expect(icons).toContainText(dota);
  await expect(icons.getByRole('list', { name: 'Покрытие иконок' })).toContainText('Косметика');
  await expect(icons.getByRole('listitem').filter({ hasText: 'Косметика' })).toContainText(/^Косметика1 из /);
  await shot(win, '19-icons-settings');

  // The protocol serves the decoded PNG (cropped to the icon's display size) and caches it.
  const probe = (url: string) =>
    win.evaluate(
      (u) =>
        new Promise<[number, number]>((resolve) => {
          const img = new Image();
          img.onload = () => resolve([img.naturalWidth, img.naturalHeight]);
          img.onerror = () => resolve([0, 0]);
          img.src = u;
        }),
      url,
    );
  expect(await probe('dc-asset://econ/econ/heroes/antimage/antimage_weapon')).toEqual([256, 170]);
  expect(await probe('dc-asset://hero/antimage')).toEqual([38, 37]);
  expect(await probe('dc-asset://econ/econ/heroes/antimage/antimage_head')).toEqual([0, 0]);
  expect(fs.existsSync(path.join(ud, 'asset-cache', 'econ', 'econ', 'heroes', 'antimage', 'antimage_weapon.png'))).toBe(true);

  // The catalog tile shows it.
  await nav(win, 'Skin Studio').click();
  await win.getByLabel('Герой').selectOption({ label: 'Anti-Mage' });
  await win.getByRole('checkbox', { name: 'Стандартные предметы' }).click();
  await win.getByLabel('Поиск по названию').fill("Anti-Mage's Glaive");
  const tileImg = win.getByTestId('cosmetic-grid').getByRole('img').first();
  await expect(tileImg).toBeVisible();
  await expect.poll(() => tileImg.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(256);
  await shot(win, '20-icons-catalog');

  expect(errors).toEqual([]);
  await app.close();
});

test('in-game coach: rune timer and example tip in the overlay, voice off, mute switch', async () => {
  const dota = fs.mkdtempSync(path.join(os.tmpdir(), 'dota 2 beta-'));
  fs.mkdirSync(path.join(dota, 'game', 'dota', 'cfg'), { recursive: true });
  const port = 4500 + Math.floor(Math.random() * 400);
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-coach-'));
  const app = await electron.launch({
    args: [ROOT, '--no-sandbox'],
    env: { ...process.env, NODE_ENV: 'test', APP_USER_DATA: ud, DOTA_PATH: dota, GSI_PORT: String(port), OPENDOTA_BASE: 'http://127.0.0.1:9/api' },
  });
  const win = await app.firstWindow();
  const errors: string[] = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.setViewportSize({ width: 1440, height: 900 });
  await nav(win, 'Live Overlay').click();
  await win.getByRole('button', { name: 'Установить файл' }).click();
  const cfgFile = path.join(dota, 'game', 'dota', 'cfg', 'gamestate_integration', 'gamestate_integration_dotacompanion.cfg');
  await expect.poll(() => fs.existsSync(cfgFile)).toBe(true);
  const token = /"token"\s+"([a-f0-9]+)"/.exec(fs.readFileSync(cfgFile, 'utf8'))![1];
  const packet = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/gsi-playing.json'), 'utf8'));
  const post = (clock: number) =>
    fetch(`http://127.0.0.1:${port}/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...packet, map: { ...packet.map, clock_time: clock, paused: false, game_state: 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS' }, auth: { token } }),
    });

  const section = win.getByRole('region', { name: 'Тренер в игре' });
  await expect(section.getByRole('switch', { name: 'Подсказки в игре' })).toHaveAttribute('aria-checked', 'true');
  await expect(section.getByRole('switch', { name: 'Озвучивать голосом' })).toHaveAttribute('aria-checked', 'false');
  await expect(section.getByRole('switch', { name: 'Время стака лесных лагерей' })).toHaveAttribute('aria-checked', 'false');

  // Game starts: the overlay opens; 18 s before the bounty runes the coach announces them.
  await post(200);
  await expect.poll(() => app.windows().length).toBe(2);
  const overlay = app.windows().find((w) => w.url().includes('overlay-window'))!;
  for (let clock = 214; clock <= 224; clock++) {
    await post(clock);
    await win.waitForTimeout(250);
  }
  await expect(overlay.getByTestId('coach-tip')).toHaveText(/^Руны богатства через (1[6-9]|20) с$/);
  await expect(overlay.getByTestId('overlay')).toHaveAttribute('data-view', 'tips');
  await overlay.screenshot({ path: path.join(SHOTS, '21-coach-tip.png') });

  // The example button shows a tip in the overlay.
  await win.waitForTimeout(500);
  await section.getByRole('button', { name: 'Показать пример подсказки' }).click();
  await expect(overlay.getByTestId('coach-tip')).toContainText('Пример подсказки');
  await shot(win, '22-coach-settings');

  // Turned off: no tips for the power rune, and the overlay says the coach is off.
  await section.getByRole('switch', { name: 'Подсказки в игре' }).click();
  await expect(section.getByRole('switch', { name: 'Подсказки в игре' })).toHaveAttribute('aria-checked', 'false');
  await overlay.waitForTimeout(9500); // the example card disappears
  for (let clock = 342; clock <= 350; clock++) await post(clock);
  await win.waitForTimeout(1500);
  await expect(overlay.getByTestId('coach-tip')).toHaveCount(0);

  expect(errors).toEqual([]);
  await app.close();
});
