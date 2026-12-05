import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopApi, MainEvents } from '../core/contracts/api';

const ERROR_PREFIX = 'DC_ERROR:'; // keep in sync with IPC_ERROR_PREFIX (preload is sandboxed, no runtime imports)

function cleanError(e: unknown): Error {
  const msg = e instanceof Error ? e.message : String(e);
  const idx = msg.indexOf(ERROR_PREFIX);
  return new Error(idx >= 0 ? msg.slice(idx + ERROR_PREFIX.length) : msg);
}

const api: DesktopApi = {
  invoke: (async (channel: string, ...args: unknown[]) => {
    try {
      return await ipcRenderer.invoke(channel, args[0]);
    } catch (e) {
      throw cleanError(e);
    }
  }) as DesktopApi['invoke'],
  on: <E extends keyof MainEvents>(event: E, cb: (payload: MainEvents[E]) => void) => {
    const listener = (_e: unknown, payload: MainEvents[E]) => cb(payload);
    ipcRenderer.on(event, listener);
    return () => ipcRenderer.removeListener(event, listener);
  },
  logError: (message, stack) => ipcRenderer.send('log:renderer-error', { message, stack }),
  platform: process.platform,
};

contextBridge.exposeInMainWorld('api', api);
if (process.argv.includes('--dc-test')) contextBridge.exposeInMainWorld('__DC_TEST__', true);
