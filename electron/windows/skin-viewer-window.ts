import { BrowserWindow } from 'electron';
import { THEME_BG } from './main-window';
import { paths } from '../paths';

/**
 * Detached 3D Skin Viewer window (stage 4). Opens the viewer route for a hero + loadout so it
 * can sit next to the game on a second monitor.
 */
export function createSkinViewerWindow(heroId: number, setId?: number): BrowserWindow {
  const win = new BrowserWindow({
    width: 900,
    height: 900,
    minWidth: 600,
    minHeight: 600,
    backgroundColor: THEME_BG,
    title: 'Skin Viewer — Dota Companion',
    autoHideMenuBar: true,
    webPreferences: { preload: paths.preload(), contextIsolation: true, nodeIntegration: false, sandbox: true, additionalArguments: process.env.NODE_ENV === 'test' ? ['--dc-test'] : [] },
  });
  const hash = `/viewer/${heroId}${setId ? `?set=${setId}` : ''}`;
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}#${hash}`);
  else void win.loadFile(paths.rendererHtml(), { hash });
  return win;
}
