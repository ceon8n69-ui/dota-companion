import { BrowserWindow, screen } from 'electron';
import { paths } from '../paths';

/**
 * Transparent always-on-top overlay window (wired up in stage 7 — Live Overlay).
 * Information only: click-through when idle, never sends input to the game.
 */
export interface OverlayBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function createOverlayWindow(bounds?: OverlayBounds, opacity = 0.92): BrowserWindow {
  const area = screen.getPrimaryDisplay().workArea;
  const win = new BrowserWindow({
    x: bounds?.x ?? area.x + area.width - 380,
    y: bounds?.y ?? area.y + 80,
    width: bounds?.width ?? 360,
    height: bounds?.height ?? 480,
    frame: false,
    transparent: true,
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: true,
    show: false,
    opacity,
    webPreferences: { preload: paths.preload(), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setIgnoreMouseEvents(true, { forward: true });
  const hash = '#/overlay';
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL + hash);
  else void win.loadFile(paths.rendererHtml(), { hash: '/overlay' });
  return win;
}
