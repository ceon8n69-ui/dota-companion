import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
  contract,
  IPC_ERROR_PREFIX,
  type Channel,
  type ChannelOutput,
  type MainEvents,
} from '../../core/contracts/api';
import { fetchDotaInventory, matchInventory, resolveSteamId } from '../../core/cosmetics-engine/steam-inventory';
import { backupDatabase, type AppDb } from '../../database/client';
import * as cosmetics from '../../database/repositories/cosmetics';
import * as heroes from '../../database/repositories/heroes';
import { currentDataVersion } from '../../database/repositories/ingest';
import * as inventory from '../../database/repositories/inventory';
import * as sets from '../../database/repositories/sets';
import { getSettings, updateSettings } from '../../database/repositories/settings';
import { fetchJson, fetchText, updateGameData } from '../data-service';
import { logFilePath, logger } from '../logger';
import { sendToAll } from './events';
import { paths } from '../paths';
import { checkForAppUpdates } from '../updater';
import { applySettingsSideEffects } from '../settings-effects';
import * as models from '../../database/repositories/models';
import { importModelFolder, modelUrl } from '../model-library';
import { createSkinViewerWindow } from '../windows/skin-viewer-window';
import { analyze, draftStatus, syncDraft } from '../draft-service';
import { benchmarks, recommend } from '../build-service';
import * as live from '../live-service';
import * as overlay from '../overlay-service';
import * as analytics from '../analytics-service';
import { clearFailedAssets } from '../asset-protocol';
import { gameIconsStatus, resetGamePackage } from '../game-icons';
import { testTip, toggleCoach } from '../coach-service';

type Handler<C extends Channel> = (input: any) => ChannelOutput<C> | Promise<ChannelOutput<C>>;

/** Operations worth an info log line (mutations and network actions). */
const LOGGED = new Set<Channel>([
  'data.update',
  'sets.save',
  'sets.duplicate',
  'sets.delete',
  'inventory.sync',
  'inventory.clear',
  'settings.set',
  'app.backupDatabase',
  'models.importFolder',
  'models.clear',
  'draft.sync',
  'live.installConfig',
  'live.removeConfig',
  'live.disableOtherConfig',
  'overlay.toggle',
  'matches.sync',
  'matches.fetchDetail',
  'matches.requestParse',
  'matches.clear',
]);

export { sendToAll };

export function registerIpc(db: AppDb): void {
  const handle = <C extends Channel>(channel: C, fn: Handler<C>) => {
    ipcMain.handle(channel, async (_event, raw) => {
      const schema = contract[channel];
      const parsed = schema.safeParse(raw);
      if (!parsed.success) {
        const msg = parsed.error.issues.map((i) => i.message).join('; ');
        logger.warn(`IPC ${channel}: invalid input`, msg);
        throw new Error(`${IPC_ERROR_PREFIX}Некорректные данные: ${msg}`);
      }
      try {
        const t0 = Date.now();
        const out = await fn(parsed.data);
        if (LOGGED.has(channel)) logger.info(`IPC ${channel} ok (${Date.now() - t0} ms)`);
        return out;
      } catch (e) {
        logger.error(`IPC ${channel} failed`, e);
        throw new Error(`${IPC_ERROR_PREFIX}${(e as Error).message}`);
      }
    });
  };

  handle('app.info', () => {
    const v = currentDataVersion(db);
    return {
      appVersion: app.getVersion(),
      isPackaged: app.isPackaged,
      userDataPath: paths.userData(),
      logPath: logFilePath(),
      dataVersion: v?.version ?? null,
      patch: v?.patch ?? null,
      dataOrigin: v?.origin ?? null,
      dataImportedAt: v?.importedAt ?? null,
      stats: v?.stats ?? null,
    };
  });
  handle('app.openLogs', async () => {
    await shell.openPath(path.dirname(logFilePath()));
  });
  handle('app.backupDatabase', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const defaultPath = path.join(paths.backups(), `dota-companion-${stamp}.sqlite`);
    fs.mkdirSync(paths.backups(), { recursive: true });
    let target = defaultPath;
    if (process.env.NODE_ENV !== 'test' && win) {
      const res = await dialog.showSaveDialog(win, {
        defaultPath,
        filters: [{ name: 'SQLite', extensions: ['sqlite'] }],
      });
      if (res.canceled || !res.filePath) return null;
      target = res.filePath;
    }
    await backupDatabase(db, target);
    return { path: target };
  });
  handle('app.checkForUpdates', () => checkForAppUpdates());
  handle('app.openExternal', async (url: string) => {
    if (!/^https:\/\//.test(url)) throw new Error('Разрешены только https-ссылки');
    await shell.openExternal(url);
  });

  handle('data.update', () => updateGameData(db, (p) => sendToAll('data.progress', p)));

  handle('heroes.list', () => heroes.listHeroes(db));
  handle('heroes.get', (id: number) => heroes.getHero(db, id));
  handle('items.list', () => heroes.listGameItems(db));

  handle('cosmetics.search', (f) => cosmetics.searchCosmetics(db, f));
  handle('cosmetics.get', (id: number) => cosmetics.getCosmetic(db, id));
  handle('cosmetics.forHero', (id: number) => cosmetics.heroCosmeticsBundle(db, id));
  handle('cosmetics.heroSlotNames', () => cosmetics.distinctSlotNames(db));
  handle('cosmetics.toggleFavorite', (id: number) => cosmetics.toggleFavorite(db, id));
  handle('cosmetics.markViewed', (id: number) => cosmetics.markViewed(db, id));
  handle('cosmetics.recent', () => cosmetics.recentViews(db));

  handle('sets.list', (input?: { heroId?: number | null }) => sets.listSets(db, input?.heroId));
  handle('sets.get', (id: number) => sets.getSet(db, id));
  handle('sets.save', (input) => sets.saveSet(db, input));
  handle('sets.duplicate', (id: number) => sets.duplicateSet(db, id));
  handle('sets.delete', (id: number) => sets.deleteSet(db, id));
  handle('sets.toggleFavorite', (id: number) => sets.toggleSetFavorite(db, id));

  handle('inventory.status', () => inventory.inventoryStatus(db));
  handle('inventory.sync', async (input: string) => {
    const steamId = await resolveSteamId(input, fetchText);
    const assets = await fetchDotaInventory(steamId, fetchJson);
    const { matches, unmatched } = matchInventory(assets, inventory.catalogNames(db));
    inventory.replaceInventory(db, steamId, assets, matches);
    updateSettings(db, { steamId });
    logger.info(`Inventory synced: ${assets.length} assets, ${matches.size} matched, ${unmatched.length} unmatched`);
    return { ...inventory.inventoryStatus(db), unmatchedNames: unmatched.slice(0, 200) };
  });
  handle('inventory.clear', () => inventory.clearInventory(db));
  handle('collection.summary', () => cosmetics.collectionSummary(db));

  handle('models.status', () => models.modelLibraryStatus(db, getSettings(db).modelLibraryPath));
  handle('models.importFolder', (folder?: string) => importModelFolder(db, folder));
  handle('models.clear', () => {
    models.clearModelLibrary(db);
    updateSettings(db, { modelLibraryPath: null });
  });
  handle('models.resolve', ({ heroId, assignments }: { heroId: number; assignments: Record<string, number> }) => {
    const r = models.resolveLoadoutModels(db, heroId, assignments);
    const url = (assetId: number | null) => {
      const a = assetId ? models.getModelAsset(db, assetId) : null;
      return a ? modelUrl(a.id, a.localPath) : null;
    };
    return { ...r, base: { ...r.base, url: url(r.base.assetId) }, parts: r.parts.map((p) => ({ ...p, url: url(p.assetId) })) };
  });
  handle('viewer.getPreset', () => models.getViewerPreset(db));
  handle('viewer.savePreset', (p) => models.saveViewerPreset(db, p));
  handle('viewer.openWindow', ({ heroId, setId }: { heroId: number; setId?: number | null }) => {
    createSkinViewerWindow(heroId, setId ?? undefined);
  });

  handle('draft.status', (bracket) => draftStatus(db, bracket));
  handle('draft.sync', (bracket) => syncDraft(db, bracket, (p) => sendToAll('draft.progress', p)));
  handle('draft.analyze', ({ bracket, ...state }) => analyze(db, bracket, state));

  handle('builds.recommend', (input) => recommend(db, input));

  handle('live.status', () => live.liveStatus(db));
  handle('live.state', () => live.liveState());
  handle('live.installConfig', async (p?: string | null) => {
    const st = await live.installGsiConfig(db, p ?? null);
    resetGamePackage();
    clearFailedAssets();
    return st;
  });
  handle('coach.toggle', () => toggleCoach(db));
  handle('coach.test', () => testTip());
  handle('live.disableOtherConfig', ({ dotaPath, file }) => live.disableOtherConfig(db, dotaPath, file));
  handle('assets.status', () => gameIconsStatus(db));
  handle('assets.chooseDotaFolder', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const res = await dialog.showOpenDialog(win!, { title: 'Папка Dota 2 (dota 2 beta)', properties: ['openDirectory'] });
    const dir = res.canceled ? null : (res.filePaths[0] ?? null);
    if (dir) {
      if (!fs.existsSync(path.join(dir, 'game', 'dota', 'pak01_dir.vpk'))) throw new Error(`В папке нет файлов Dota 2 (game/dota/pak01_dir.vpk): ${dir}`);
      updateSettings(db, { gsi: { ...getSettings(db).gsi, dotaPath: dir } });
      resetGamePackage();
      clearFailedAssets();
    }
    return gameIconsStatus(db);
  });
  handle('assets.recheck', () => {
    resetGamePackage();
    clearFailedAssets();
    return gameIconsStatus(db);
  });
  handle('live.removeConfig', () => live.removeGsiConfig(db));
  handle('live.chooseDotaFolder', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const res = await dialog.showOpenDialog(win!, { title: 'Папка Dota 2 (dota 2 beta)', properties: ['openDirectory'] });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });
  handle('live.getDraftContext', () => live.draftContext());
  handle('live.setDraftContext', (c) => live.setDraftContext(c));
  handle('live.benchmarks', (heroId: number) => benchmarks(db, heroId));
  handle('matches.status', () => analytics.matchesStatus(db));
  handle('matches.sync', async (input?: string) => {
    const r = await analytics.syncMatches(db, input, (p) => sendToAll('matches.progress', p));
    sendToAll('matches.synced', r);
    return r;
  });
  handle('matches.list', (q) => analytics.listMatches(db, q));
  handle('matches.get', (matchId: number) => analytics.getMatchView(db, matchId));
  handle('matches.fetchDetail', (matchId: number) => analytics.fetchDetail(db, matchId));
  handle('matches.requestParse', (matchId: number) => analytics.requestParse(matchId));
  handle('matches.clear', () => analytics.clearMatches(db));
  handle('analytics.summary', (f) => analytics.analyticsSummary(db, f));
  handle('analytics.compare', ({ a, b }) => analytics.analyticsCompare(db, a, b));
  handle('analytics.coach', () => analytics.coachReport(db));
  handle('overlay.toggle', () => {
    const visible = overlay.toggleOverlay(db);
    sendToAll('overlay.visible', visible);
    return visible;
  });
  handle('overlay.isVisible', () => !!overlay.overlayWindow());
  handle('overlay.setInteractive', (v: boolean) => overlay.setOverlayInteractive(v));
  handle('overlay.resetPosition', () => overlay.resetOverlayPosition(db));

  handle('settings.get', () => getSettings(db));
  handle('settings.set', (patch) => {
    const prev = getSettings(db);
    const next = updateSettings(db, patch);
    applySettingsSideEffects(next);
    overlay.applyOverlaySettings(db);
    if (prev.gsi.port !== next.gsi.port) void live.restartGsiServer(db).then(() => live.repairGsiConfigs(db));
    sendToAll('settings.changed', next);
    return next;
  });

  ipcMain.on('log:renderer-error', (_e, payload: { message: string; stack?: string }) => {
    logger.error('Renderer error:', payload?.message, payload?.stack ?? '');
  });
}
