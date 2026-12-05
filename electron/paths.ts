import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/** Tests and power users can redirect all user data with APP_USER_DATA. */
export function initUserDataPath(): void {
  const custom = process.env.APP_USER_DATA;
  if (custom) {
    fs.mkdirSync(custom, { recursive: true });
    app.setPath('userData', custom);
  }
}

const resources = () => (app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '../..'));

export const paths = {
  userData: () => app.getPath('userData'),
  database: () => path.join(app.getPath('userData'), 'dota-companion.sqlite'),
  backups: () => path.join(app.getPath('userData'), 'backups'),
  assetCache: () => path.join(app.getPath('userData'), 'asset-cache'),
  migrations: () => (app.isPackaged ? path.join(process.resourcesPath, 'migrations') : path.join(resources(), 'database/migrations')),
  seed: () => (app.isPackaged ? path.join(process.resourcesPath, 'seed/bundle.json.gz') : path.join(resources(), 'resources/seed/bundle.json.gz')),
  icon: () => (app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(resources(), 'assets/icons/icon.png')),
  preload: () => path.join(__dirname, '../preload/preload.js'),
  rendererHtml: () => path.join(__dirname, '../renderer/index.html'),
};
