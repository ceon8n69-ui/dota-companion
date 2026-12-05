import { BrowserWindow } from 'electron';
import type { MainEvents } from '../../core/contracts/api';

export function sendToAll<E extends keyof MainEvents>(event: E, payload: MainEvents[E]): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(event, payload);
}
