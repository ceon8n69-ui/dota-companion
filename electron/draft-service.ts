import { net } from 'electron';
import type { DraftAnalysis, DraftState, RankBracket } from '../core/draft-engine/types';
import type { DraftStatus } from '../core/contracts/api';
import { analyzeDraft, DraftModel } from '../core/draft-engine/engine';
import { daysForPatch, OPENDOTA_API, type HttpGet } from '../core/draft-engine/opendota';
import { syncDraftStats, type SyncProgress, type SyncResult } from '../core/draft-engine/sync';
import type { AppDb } from '../database/client';
import * as repo from '../database/repositories/draft';
import { logger } from './logger';

const base = () => process.env.OPENDOTA_BASE ?? OPENDOTA_API;

export const httpGet: HttpGet = async (url) => {
  const res = await net.fetch(url, { headers: { 'User-Agent': 'DotaCompanion' } });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON error page */
  }
  const num = (h: string) => (res.headers.get(h) === null ? null : Number(res.headers.get(h)));
  return { status: res.status, json, remainingMinute: num('x-rate-limit-remaining-minute'), remainingDay: num('x-rate-limit-remaining-day') };
};

const syncing = new Map<RankBracket, Promise<SyncResult>>();
const modelCache = new Map<string, { stamp: string; model: DraftModel }>();

function store(db: AppDb) {
  return {
    storedDays: (p: string, b: RankBracket) => repo.storedDays(db, p, b),
    storeDay: (p: string, b: RankBracket, d: number, data: Parameters<typeof repo.storeDay>[4], c: boolean, s: string, f: number) =>
      repo.storeDay(db, p, b, d, data, c, s, f),
    pruneOtherPatches: (p: string) => repo.pruneOtherPatches(db, p),
    storePositions: (r: Array<{ hero: number; pos: number; games: number }>, s: string) => repo.storePositions(db, r, s),
    positionsFetchedAt: () => repo.positionsFetchedAt(db),
  };
}

export function draftStatus(db: AppDb, bracket: RankBracket): DraftStatus {
  const patch = repo.currentPatch(db);
  if (!patch) return { patch: null, patchStart: null, bracket, days: 0, expectedDays: 0, matches: 0, lastFetchedAt: null, syncing: false };
  const days = repo.storedDays(db, patch.name, bracket);
  return {
    patch: patch.name,
    patchStart: patch.releasedAt,
    bracket,
    days: days.length,
    expectedDays: daysForPatch(patch.releasedAt, Math.floor(Date.now() / 1000)).length,
    matches: days.reduce((a, d) => a + d.matches, 0),
    lastFetchedAt: days.length ? Math.max(...days.map((d) => d.fetchedAt)) : null,
    syncing: syncing.has(bracket),
  };
}

export function syncDraft(db: AppDb, bracket: RankBracket, onProgress: (p: SyncProgress) => void): Promise<SyncResult> {
  const running = syncing.get(bracket);
  if (running) return running;
  const patch = repo.currentPatch(db);
  if (!patch) return Promise.reject(new Error('Нет данных о текущем патче — обновите игровые данные'));
  const t0 = Date.now();
  const p = syncDraftStats({
    get: httpGet,
    store: store(db),
    patch: patch.name,
    patchStart: patch.releasedAt,
    bracket,
    base: base(),
    delayMs: Number(process.env.OPENDOTA_DELAY_MS ?? 1100), // stay under 60 requests/minute
    onProgress,
  })
    .then((r) => {
      logger.info(`Draft stats synced (${bracket}) in ${Date.now() - t0} ms`, r);
      modelCache.delete(`${patch.name}:${bracket}`);
      return r;
    })
    .catch((e) => {
      logger.error(`Draft stats sync failed (${bracket})`, e);
      throw new Error(`Не удалось загрузить статистику OpenDota: ${(e as Error).message}`);
    })
    .finally(() => syncing.delete(bracket));
  syncing.set(bracket, p);
  return p;
}

export function analyze(db: AppDb, bracket: RankBracket, state: DraftState): DraftAnalysis {
  const patch = repo.currentPatch(db);
  if (!patch) throw new Error('Нет данных о текущем патче');
  const key = `${patch.name}:${bracket}`;
  const days = repo.storedDays(db, patch.name, bracket);
  const stamp = `${days.length}:${Math.max(0, ...days.map((d) => d.fetchedAt))}:${repo.positionsFetchedAt(db) ?? 0}`;
  let cached = modelCache.get(key);
  if (!cached || cached.stamp !== stamp) {
    cached = { stamp, model: new DraftModel(repo.loadDraftStats(db, patch.name, bracket), repo.heroMetas(db)) };
    modelCache.set(key, cached);
  }
  return analyzeDraft(cached.model, state);
}
