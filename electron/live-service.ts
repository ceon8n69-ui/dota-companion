import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import type { DraftContext, LiveStatus } from '../core/contracts/api';
import { dotaPathsFromLibraryFolders, GSI_CONFIG_NAME, gsiConfigText, normalizeGsi } from '../core/game-bridge/gsi';
import type { GsiPayload, LiveState } from '../core/game-bridge/types';
import type { AppDb } from '../database/client';
import { getSettings, updateSettings } from '../database/repositories/settings';
import { sendToAll } from './ipc/events';
import { logger } from './logger';

/**
 * Receives Dota 2 Game State Integration packets on 127.0.0.1, keeps the latest state,
 * detects whether the game is running and shares the draft context between windows.
 */
const STALE_MS = 15_000;
let server: http.Server | null = null;
let latest: LiveState | null = null;
let lastPacketAt: number | null = null;
let gameRunning = false;
let pollTimer: NodeJS.Timeout | null = null;
let serverError: string | null = null;
let packetsAccepted = 0;
let packetsRejected = 0;
let launchOptionActive: boolean | null = null;
let lastRejectedToken: string | null = null;
let configWrittenAt: number | null = null;
let heroIdByNpc = new Map<string, number>();
let context: DraftContext = { enemies: [], allies: [], mySide: 'radiant', myHeroId: null, myPosition: null };
const listeners = new Set<(running: boolean) => void>();

export function onGameRunningChange(cb: (running: boolean) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function ensureGsiToken(db: AppDb): string {
  const s = getSettings(db);
  if (s.gsi.token) return s.gsi.token;
  const token = crypto.randomBytes(16).toString('hex');
  updateSettings(db, { gsi: { ...s.gsi, token } });
  return token;
}

export function startGsiServer(db: AppDb): Promise<void> {
  heroIdByNpc = new Map(
    (db.$client.prepare(`SELECT id, npc_name AS npc FROM heroes`).all() as Array<{ id: number; npc: string }>).map((h) => [h.npc, h.id]),
  );
  const port = Number(process.env.GSI_PORT) || getSettings(db).gsi.port;
  const token = ensureGsiToken(db);
  return new Promise((resolve) => {
    server = http.createServer((req, res) => {
      if (req.method !== 'POST') {
        res.writeHead(405).end();
        return;
      }
      let size = 0;
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > 2_000_000) req.destroy();
        else chunks.push(c);
      });
      req.on('end', () => {
        res.writeHead(200).end();
        try {
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8')) as GsiPayload;
          if (payload.auth?.token !== token) {
            // Another tool's config, or ours from an older install with a different key.
            lastRejectedToken = typeof payload.auth?.token === 'string' ? payload.auth.token : null;
            if (packetsRejected++ === 0) logger.warn('GSI: packet with an unknown key ignored');
            return;
          }
          packetsAccepted++;
          handlePacket(payload);
        } catch (e) {
          logger.warn('GSI: bad packet', e);
        }
      });
    });
    server.on('error', (e: NodeJS.ErrnoException) => {
      serverError = e.code === 'EADDRINUSE' ? `Порт ${port} занят другим приложением. Измените порт в настройках Live Overlay.` : e.message;
      logger.error('GSI server error', e);
      resolve();
    });
    server.listen(port, '127.0.0.1', () => {
      serverError = null;
      logger.info(`GSI server listening on 127.0.0.1:${port}`);
      resolve();
    });
  });
}

export async function restartGsiServer(db: AppDb): Promise<void> {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = null;
  await startGsiServer(db);
}

const stateListeners = new Set<(s: LiveState) => void>();
/** Called for every accepted Game State Integration packet (after normalization). */
export function onLiveStateChange(cb: (s: LiveState) => void): () => void {
  stateListeners.add(cb);
  return () => stateListeners.delete(cb);
}

function handlePacket(p: GsiPayload) {
  const prevHero = latest?.hero?.id ?? null;
  latest = normalizeGsi(p, heroIdByNpc);
  lastPacketAt = Date.now();
  if (!gameRunning) setGameRunning(true);
  sendToAll('live.state', latest);
  for (const cb of stateListeners) {
    try {
      cb(latest);
    } catch (e) {
      logger.warn('Live state listener failed', e);
    }
  }
  // Own hero and side come from the game: put them into the shared draft context.
  if (latest.hero && (latest.hero.id !== prevHero || (latest.team && latest.team !== context.mySide))) {
    setDraftContext({ ...context, myHeroId: latest.hero.id, mySide: latest.team ?? context.mySide });
    sendToAll('live.hero', { heroId: latest.hero.id, team: latest.team });
  }
}

function setGameRunning(v: boolean) {
  if (gameRunning === v) return;
  gameRunning = v;
  logger.info(`Dota 2 ${v ? 'detected' : 'closed'}`);
  for (const cb of listeners) cb(v);
}

/** Process detection (Windows): GSI only talks while a match/menu is up; the process tells us the game is open. */
export function startProcessWatch(): void {
  if (process.platform !== 'win32' || pollTimer) return;
  const check = () =>
    execFile('tasklist', ['/FI', 'IMAGENAME eq dota2.exe', '/NH'], { windowsHide: true }, (err, stdout) => {
      if (err) return;
      const running = /dota2\.exe/i.test(stdout);
      if (!running && lastPacketAt && Date.now() - lastPacketAt < STALE_MS) return; // GSI says otherwise
      if (running && !gameRunning) void checkLaunchOption();
      if (!running) launchOptionActive = null;
      setGameRunning(running);
    });
  check();
  pollTimer = setInterval(check, 5000);
}

/** Reads the running game's command line to see whether -gamestateintegration is really applied. */
function checkLaunchOption(): Promise<void> {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', "(Get-CimInstance Win32_Process -Filter \"Name='dota2.exe'\" | Select-Object -First 1 -ExpandProperty CommandLine)"],
      { windowsHide: true, timeout: 8000 },
      (err, stdout) => {
        const line = String(stdout ?? '').trim();
        launchOptionActive = err || !line ? null : /-gamestateintegration\b/i.test(line);
        logger.info(`Dota 2 command line checked: launch option ${launchOptionActive === null ? 'unknown' : launchOptionActive ? 'present' : 'missing'}`);
        resolve();
      },
    );
  });
}

export function stopLive(): void {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  server?.close();
  server = null;
}

export function liveState(): LiveState | null {
  return latest;
}

export function setDraftContext(c: DraftContext): DraftContext {
  context = c;
  sendToAll('draft.context', context);
  return context;
}

export function draftContext(): DraftContext {
  return context;
}

/* ───────── Dota folder and GSI config ───────── */

function regQuery(key: string, value: string): Promise<string | null> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    execFile('reg', ['query', key, '/v', value], { windowsHide: true }, (err, out) => {
      if (err) return resolve(null);
      const m = new RegExp(`${value}\\s+REG_SZ\\s+(.+)`, 'i').exec(out);
      resolve(m ? m[1].trim() : null);
    });
  });
}

export async function detectDotaPaths(): Promise<string[]> {
  if (process.env.DOTA_PATH) return [process.env.DOTA_PATH];
  const steamRoots = new Set<string>();
  const fromReg = await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath');
  if (fromReg) steamRoots.add(path.normalize(fromReg));
  if (process.platform === 'win32') {
    steamRoots.add('C:\\Program Files (x86)\\Steam');
    steamRoots.add('C:\\Program Files\\Steam');
  }
  const found = new Set<string>();
  for (const root of steamRoots) {
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf');
    try {
      for (const p of dotaPathsFromLibraryFolders(await fs.promises.readFile(vdf, 'utf8'), path.join)) found.add(p);
    } catch {
      /* no library file here */
    }
    found.add(path.join(root, 'steamapps', 'common', 'dota 2 beta'));
  }
  return [...found].filter((p) => fs.existsSync(path.join(p, 'game', 'dota')));
}

export function configPath(dotaPath: string): string {
  return path.join(dotaPath, 'game', 'dota', 'cfg', 'gamestate_integration', GSI_CONFIG_NAME);
}

function configState(db: AppDb, dotaPath: string): 'ok' | 'outdated' | 'missing' {
  try {
    const text = fs.readFileSync(configPath(dotaPath), 'utf8');
    return text === gsiConfigText(Number(process.env.GSI_PORT) || getSettings(db).gsi.port, ensureGsiToken(db)) ? 'ok' : 'outdated';
  } catch {
    return 'missing';
  }
}

/** All installs to keep the config in: the chosen folder plus any other detected library. */
async function targetInstalls(db: AppDb): Promise<string[]> {
  const chosen = getSettings(db).gsi.dotaPath;
  const detected = await detectDotaPaths();
  return [...new Set([...(chosen ? [chosen] : []), ...detected])].filter((p) => fs.existsSync(path.join(p, 'game', 'dota')));
}

/**
 * Keeps our config in every Dota install up to date (port or key may change after a reinstall).
 * Only files we created earlier are rewritten; a missing config is installed only on request.
 */
export async function repairGsiConfigs(db: AppDb): Promise<void> {
  for (const p of await targetInstalls(db)) {
    if (configState(db, p) !== 'outdated') continue;
    await fs.promises.writeFile(configPath(p), gsiConfigText(Number(process.env.GSI_PORT) || getSettings(db).gsi.port, ensureGsiToken(db)), 'utf8');
    logger.info(`GSI config updated: ${configPath(p)}`);
  }
}

/** Integration files in the game's folder other than ours, with the address and key they send to. */
function otherConfigs(installs: string[], port: number): LiveStatus['otherConfigs'] {
  const out: LiveStatus['otherConfigs'] = [];
  for (const dotaPath of installs) {
    const dir = path.dirname(configPath(dotaPath));
    let files: string[] = [];
    try {
      files = fs.readdirSync(dir).filter((f) => /\.cfg$/i.test(f) && f !== GSI_CONFIG_NAME);
    } catch {
      continue;
    }
    for (const file of files) {
      let text = '';
      try {
        text = fs.readFileSync(path.join(dir, file), 'utf8');
      } catch {
        /* unreadable */
      }
      const uri = /"uri"\s+"([^"]+)"/i.exec(text)?.[1] ?? null;
      const token = /"token"\s+"([^"]*)"/i.exec(text)?.[1] ?? null;
      const p = uri ? Number(/:(\d+)/.exec(uri.replace(/^\w+:\/\//, ''))?.[1] ?? (uri.startsWith('https') ? 443 : 80)) : null;
      out.push({ dotaPath, file, uri, samePort: p === port, sentRejected: !!lastRejectedToken && token === lastRejectedToken });
    }
  }
  return out;
}

/** Renames another app's (or a stale) integration file so the game stops loading it; reversible. */
export async function disableOtherConfig(db: AppDb, dotaPath: string, file: string): Promise<LiveStatus> {
  const installs = await targetInstalls(db);
  if (!installs.includes(dotaPath) || !/^[\w\-. ]+\.cfg$/i.test(file) || file === GSI_CONFIG_NAME) throw new Error('Неизвестный файл');
  const from = path.join(path.dirname(configPath(dotaPath)), file);
  await fs.promises.rename(from, `${from}.disabled`);
  logger.info(`GSI: disabled another config ${from}`);
  return liveStatus(db);
}

export async function liveStatus(db: AppDb): Promise<LiveStatus> {
  const s = getSettings(db);
  const installs = await targetInstalls(db);
  const dotaPath = s.gsi.dotaPath ?? installs[0] ?? null;
  return {
    port: Number(process.env.GSI_PORT) || s.gsi.port,
    serverError,
    connected: !!lastPacketAt && Date.now() - lastPacketAt < STALE_MS,
    lastPacketAt,
    gameRunning,
    dotaPath,
    configInstalled: installs.some((p) => configState(db, p) === 'ok'),
    installs: installs.map((p) => ({ path: p, config: configState(db, p) })),
    launchOption: '-gamestateintegration',
    packetsAccepted,
    packetsRejected,
    launchOptionActive,
    configWrittenAt,
    otherConfigs: otherConfigs(installs, Number(process.env.GSI_PORT) || s.gsi.port),
  };
}

export async function installGsiConfig(db: AppDb, dotaPath?: string | null): Promise<LiveStatus> {
  const s = getSettings(db);
  if (dotaPath && !fs.existsSync(path.join(dotaPath, 'game', 'dota'))) throw new Error(`Это не папка Dota 2: ${dotaPath}`);
  if (dotaPath) updateSettings(db, { gsi: { ...getSettings(db).gsi, dotaPath } });
  const targets = await targetInstalls(db);
  if (!targets.length) throw new Error('Папка Dota 2 не найдена. Укажите её вручную.');
  // Every detected library gets the file, so the game finds it whichever install Steam launches.
  for (const target of targets) {
    const file = configPath(target);
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.writeFile(file, gsiConfigText(Number(process.env.GSI_PORT) || s.gsi.port, ensureGsiToken(db)), 'utf8');
    logger.info(`GSI config written: ${file}`);
  }
  if (!getSettings(db).gsi.dotaPath) updateSettings(db, { gsi: { ...getSettings(db).gsi, dotaPath: targets[0] } });
  configWrittenAt = Date.now();
  // Old rejections belong to the previous file; the game picks up the new one after a restart.
  packetsRejected = 0;
  return liveStatus(db);
}

export async function removeGsiConfig(db: AppDb): Promise<LiveStatus> {
  for (const p of await targetInstalls(db)) await fs.promises.rm(configPath(p), { force: true });
  logger.info('GSI config removed');
  return liveStatus(db);
}
