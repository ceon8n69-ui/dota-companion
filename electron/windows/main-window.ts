import { BrowserWindow, shell } from 'electron';
import { logger } from '../logger';
import { paths } from '../paths';

export const THEME_BG = '#0B0D12';

export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: THEME_BG,
    title: 'Dota Companion',
    icon: paths.icon(),
    titleBarStyle: process.platform === 'win32' ? 'hidden' : 'default',
    titleBarOverlay: process.platform === 'win32' ? { color: THEME_BG, symbolColor: '#F3F4F6', height: 36 } : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: paths.preload(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: process.env.NODE_ENV === 'test' ? ['--dc-test'] : [],
    },
  });

  win.once('ready-to-show', () => {
    if (process.env.NODE_ENV !== 'test' || process.env.SHOW_WINDOW) win.show();
  });

  // External links open in the system browser; the app never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://') && !url.startsWith(process.env.ELECTRON_RENDERER_URL ?? '\0')) e.preventDefault();
  });
  win.webContents.on('render-process-gone', (_e, details) => logger.error('Renderer crashed', details));

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(paths.rendererHtml());
  return win;
}
