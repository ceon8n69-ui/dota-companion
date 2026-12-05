import { app } from 'electron';
import electronUpdater from 'electron-updater';
import { logger } from './logger';

const { autoUpdater } = electronUpdater;

type UpdateStatus = { status: 'disabled' | 'checking' | 'up-to-date' | 'available' | 'error'; message?: string };

let initialized = false;

function init() {
  if (initialized) return;
  initialized = true;
  autoUpdater.logger = logger;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
}

/** Application updates via GitHub Releases (electron-builder publish config). Only in installed builds. */
export async function checkForAppUpdates(): Promise<UpdateStatus> {
  if (!app.isPackaged) return { status: 'disabled', message: 'Обновления работают только в установленной версии' };
  init();
  try {
    const res = await autoUpdater.checkForUpdates();
    if (res?.isUpdateAvailable) {
      return { status: 'available', message: `Доступна версия ${res.updateInfo.version}, загрузка в фоне` };
    }
    return { status: 'up-to-date', message: `Установлена последняя версия ${app.getVersion()}` };
  } catch (e) {
    logger.warn('Update check failed', e);
    return { status: 'error', message: (e as Error).message };
  }
}
