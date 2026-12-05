import { net } from 'electron';
import fs from 'node:fs';
import zlib from 'node:zlib';
import type { DataProgress, DataUpdateResult } from '../core/contracts/api';
import { buildBundle, bundleStats, isDataBundle } from '../core/patch-manager/build-bundle';
import type { DataBundle } from '../core/patch-manager/types';
import type { AppDb } from '../database/client';
import { currentDataVersion, ingestBundle } from '../database/repositories/ingest';
import { logger } from './logger';
import { paths } from './paths';

export async function fetchText(url: string): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await net.fetch(url, { headers: { 'User-Agent': 'DotaCompanion' } });
      if (!res.ok) throw new Error(`HTTP ${res.status} — ${url}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
  throw lastErr;
}

export async function fetchJson(url: string): Promise<unknown> {
  const res = await net.fetch(url, { headers: { 'User-Agent': 'DotaCompanion' } });
  if (res.status === 403) throw new Error('Steam вернул 403: инвентарь скрыт настройками приватности');
  if (res.status === 429) throw new Error('Steam временно ограничил запросы, попробуйте через минуту');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export function readSeed(): DataBundle {
  const raw = zlib.gunzipSync(fs.readFileSync(paths.seed())).toString('utf8');
  const bundle = JSON.parse(raw);
  if (!isDataBundle(bundle)) throw new Error('Повреждённый файл начальных данных');
  return bundle;
}

/** First start (or app update shipping a newer seed): load the bundled offline data. */
export function ensureSeedData(db: AppDb): void {
  const current = currentDataVersion(db);
  if (current && current.origin === 'online') return;
  const t0 = Date.now();
  const seed = readSeed();
  if (current && current.version === seed.version) return;
  ingestBundle(db, seed, 'seed');
  logger.info(`Seed data ${seed.version} imported in ${Date.now() - t0} ms`, bundleStats(seed));
}

let running: Promise<DataUpdateResult> | null = null;

/** Download fresh data from upstream; ingest only when anything changed. */
export function updateGameData(db: AppDb, onProgress: (p: DataProgress) => void): Promise<DataUpdateResult> {
  running ??= (async () => {
    const previous = currentDataVersion(db);
    logger.info('Game data update started', { previous: previous?.version });
    try {
      const bundle = await buildBundle(fetchText, (step, done, total) => onProgress({ step, done, total }));
      const stats = bundleStats(bundle);
      if (previous?.version === bundle.version) {
        logger.info('Game data already up to date', bundle.version);
        return { updated: false, version: bundle.version, previousVersion: previous.version, stats };
      }
      ingestBundle(db, bundle, 'online');
      logger.info('Game data updated', { from: previous?.version, to: bundle.version, stats });
      return { updated: true, version: bundle.version, previousVersion: previous?.version ?? null, stats };
    } catch (e) {
      logger.error('Game data update failed', e);
      throw new Error(`Не удалось обновить данные: ${(e as Error).message}. Работа продолжается на локальной базе.`);
    }
  })().finally(() => {
    running = null;
  });
  return running;
}
