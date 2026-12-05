import { app, BrowserWindow, globalShortcut } from 'electron';
import type { AppSettings } from '../core/contracts/settings';
import { logger } from './logger';

let registered: string[] = [];

function focusAndNavigate(route: string) {
  const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.webContents.send('navigate', route);
}

/** Apply settings that affect the OS: global hotkeys and launch on startup. */
export function applySettingsSideEffects(s: AppSettings): void {
  for (const acc of registered) globalShortcut.unregister(acc);
  registered = [];
  const bind = (acc: string, fn: () => void) => {
    try {
      if (acc && globalShortcut.register(acc, fn)) registered.push(acc);
      else logger.warn(`Hotkey ${acc} is taken by another application`);
    } catch (e) {
      logger.warn(`Invalid hotkey ${acc}`, e);
    }
  };
  bind(s.hotkeys.openSkinStudio, () => focusAndNavigate('/skins'));
  bind(s.hotkeys.draftAnalyzer, () => focusAndNavigate('/draft'));

  if (app.isPackaged && process.platform === 'win32') {
    app.setLoginItemSettings({ openAtLogin: s.launchOnStartup });
  }
}
