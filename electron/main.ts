import { app, BrowserWindow, dialog, globalShortcut } from 'electron';
import { closeDatabase, openDatabase, type AppDb } from '../database/client';
import { getSettings } from '../database/repositories/settings';
import { autoBackup } from './backup';
import { registerAssetProtocol, registerAssetSchemePrivileges } from './asset-protocol';
import { ensureSeedData, updateGameData } from './data-service';
import { syncDraft } from './draft-service';
import { maybeAutoSync } from './analytics-service';
import { onLiveState as onCoachState, toggleCoach } from './coach-service';
import { onGameRunningChange, onLiveStateChange, repairGsiConfigs, startGsiServer, startProcessWatch, stopLive } from './live-service';
import { overlayWindow, showOverlay, toggleOverlay, toggleOverlayLock } from './overlay-service';
import { setHotkeyActions } from './settings-effects';
import { registerIpc, sendToAll } from './ipc';
import { logger } from './logger';
import { registerModelProtocol } from './model-library';
import { initUserDataPath, paths } from './paths';
import { applySettingsSideEffects } from './settings-effects';
import { checkForAppUpdates } from './updater';
import { createMainWindow } from './windows/main-window';

initUserDataPath();
registerAssetSchemePrivileges();

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let db: AppDb | null = null;
let mainWindow: BrowserWindow | null = null;

process.on('uncaughtException', (e) => logger.error('Uncaught exception', e));
process.on('unhandledRejection', (e) => logger.error('Unhandled rejection', e));

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(async () => {
  logger.info(`Dota Companion ${app.getVersion()} starting`, { userData: paths.userData() });
  try {
    db = openDatabase({ file: paths.database(), migrationsFolder: paths.migrations() });
    ensureSeedData(db);
  } catch (e) {
    logger.error('Database initialization failed', e);
    dialog.showErrorBox('Dota Companion', `Не удалось открыть локальную базу данных:\n${(e as Error).message}`);
    app.exit(1);
    return;
  }

  registerAssetProtocol(db);
  registerModelProtocol(db);
  registerIpc(db);
  setHotkeyActions({
    toggleOverlay: () => sendToAll('overlay.visible', toggleOverlay(db!)),
    toggleOverlayLock: () => toggleOverlayLock(),
    toggleCoach: () => toggleCoach(db!),
  });
  onLiveStateChange((s) => onCoachState(db!, s));
  const settings = getSettings(db);
  applySettingsSideEffects(settings);
  await startGsiServer(db);
  startProcessWatch();
  void repairGsiConfigs(db).catch((e) => logger.warn('GSI config repair failed', e));
  onGameRunningChange((running) => {
    sendToAll('live.game', { running });
    if (running && getSettings(db!).overlay.autoShow && !overlayWindow()) {
      showOverlay(db!);
      sendToAll('overlay.visible', true);
    }
    // OpenDota receives a finished match a few minutes after the game ends.
    if (!running && process.env.NODE_ENV !== 'test') {
      setTimeout(() => maybeAutoSync(db!, 0, (r) => sendToAll('matches.synced', r)), 5 * 60_000);
    }
  });
  mainWindow = createMainWindow();
  // Closing the main window closes the overlay too, so the app can quit.
  mainWindow.on('closed', () => overlayWindow()?.close());

  // Background refresh of game data (never blocks the UI; the local DB keeps working offline).
  if (settings.autoUpdateData && process.env.NODE_ENV !== 'test') {
    setTimeout(() => {
      updateGameData(db!, (p) => sendToAll('data.progress', p)).catch(() => undefined);
    }, 5000);
  }
  if (settings.autoUpdateApp) void checkForAppUpdates();
  if (settings.autoUpdateData && process.env.NODE_ENV !== 'test') {
    setTimeout(() => {
      syncDraft(db!, getSettings(db!).draftBracket, (p) => sendToAll('draft.progress', p)).catch(() => undefined);
    }, 30_000);
    setTimeout(() => maybeAutoSync(db!, 6 * 3600, (r) => sendToAll('matches.synced', r)), 60_000);
  }
  if (process.env.NODE_ENV !== 'test') void autoBackup(db);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopLive();
  if (db) {
    closeDatabase(db);
    db = null;
    logger.info('Database closed');
  }
});
