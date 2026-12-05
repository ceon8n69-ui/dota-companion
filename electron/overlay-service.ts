import { BrowserWindow, screen } from 'electron';
import type { AppDb } from '../database/client';
import { getSettings, updateSettings } from '../database/repositories/settings';
import { logger } from './logger';
import { createOverlayWindow } from './windows/overlay-window';

/**
 * Overlay window lifecycle: show/hide, opacity, saved bounds and mouse pass-through.
 * The window ignores the mouse (clicks go to the game) unless the user hovers the panel
 * (if enabled) or switches it to interactive mode with the hotkey.
 */
let win: BrowserWindow | null = null;
let locked = false; // interactive mode from hotkey
let saveTimer: NodeJS.Timeout | null = null;

function onScreen(b: { x: number; y: number; width: number; height: number }) {
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return b.x + 40 > a.x && b.y + 20 > a.y && b.x < a.x + a.width - 40 && b.y < a.y + a.height - 20;
  });
}

export function overlayWindow(): BrowserWindow | null {
  return win && !win.isDestroyed() ? win : null;
}

export function showOverlay(db: AppDb): BrowserWindow {
  const s = getSettings(db).overlay;
  if (overlayWindow()) {
    win!.showInactive();
    return win!;
  }
  win = createOverlayWindow(s.bounds && onScreen(s.bounds) ? s.bounds : undefined, s.opacity);
  const persist = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!overlayWindow()) return;
      updateSettings(db, { overlay: { ...getSettings(db).overlay, bounds: win!.getBounds() } });
    }, 400);
  };
  win.on('moved', persist);
  win.on('resized', persist);
  win.on('closed', () => {
    win = null;
    locked = false;
  });
  win.once('ready-to-show', () => win?.showInactive());
  logger.info('Overlay shown');
  return win;
}

export function hideOverlay(): void {
  if (overlayWindow()) win!.close();
}

export function toggleOverlay(db: AppDb): boolean {
  if (overlayWindow()) {
    hideOverlay();
    return false;
  }
  showOverlay(db);
  return true;
}

/** Called by the overlay renderer on hover, or by the hotkey. */
export function setOverlayInteractive(interactive: boolean, fromHotkey = false): boolean {
  const w = overlayWindow();
  if (!w) return false;
  if (fromHotkey) locked = interactive;
  const on = interactive || locked;
  w.setIgnoreMouseEvents(!on, { forward: true });
  if (fromHotkey) {
    w.webContents.send('overlay.interactive', on);
    if (on) w.focus();
  }
  return on;
}

export function toggleOverlayLock(): boolean {
  return setOverlayInteractive(!locked, true);
}

export function applyOverlaySettings(db: AppDb): void {
  const w = overlayWindow();
  if (!w) return;
  const s = getSettings(db).overlay;
  w.setOpacity(s.opacity);
}

export function resetOverlayPosition(db: AppDb): void {
  updateSettings(db, { overlay: { ...getSettings(db).overlay, bounds: null } });
  if (overlayWindow()) {
    hideOverlay();
    showOverlay(db);
  }
}
