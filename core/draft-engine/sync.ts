import { daysForPatch, explorer, fetchDay, OPENDOTA_API, RateLimitedError, SQL, utcDayStart, type DayRow, type HttpGet } from './opendota';
import type { RankBracket } from './types';

/** Storage operations the sync needs (implemented by the database repository). */
export interface DraftStore {
  storedDays(patch: string, bracket: RankBracket): Array<{ day: number; complete: boolean; fetchedAt: number }>;
  storeDay(patch: string, bracket: RankBracket, day: number, data: DayRow, complete: boolean, source: string, fetchedAt: number): void;
  pruneOtherPatches(patch: string): void;
  storePositions(rows: Array<{ hero: number; pos: number; games: number }>, source: string): void;
  positionsFetchedAt(): number | null;
}

export interface SyncProgress {
  bracket: RankBracket;
  done: number;
  total: number;
  step: string;
}

export interface SyncResult {
  fetchedDays: number;
  skippedDays: number;
  positionsUpdated: boolean;
  remainingDailyRequests: number | null;
  stoppedReason: string | null;
}

const PARTIAL_REFRESH_SEC = 6 * 3600;
const POSITIONS_REFRESH_SEC = 7 * 86400;

/**
 * Bring local draft statistics for a patch + bracket up to date. Completed days are fetched once;
 * the current (and previous, still filling) day is refreshed every 6 hours. Safe to call often.
 */
export async function syncDraftStats(opts: {
  get: HttpGet;
  store: DraftStore;
  patch: string;
  patchStart: number;
  bracket: RankBracket;
  now?: number;
  maxDays?: number;
  base?: string;
  delayMs?: number;
  onProgress?: (p: SyncProgress) => void;
}): Promise<SyncResult> {
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const base = opts.base ?? OPENDOTA_API;
  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
  opts.store.pruneOtherPatches(opts.patch);

  const stored = new Map(opts.store.storedDays(opts.patch, opts.bracket).map((d) => [d.day, d]));
  const today = utcDayStart(now);
  const due = daysForPatch(opts.patchStart, now, opts.maxDays).filter((day) => {
    const s = stored.get(day);
    if (!s) return true;
    if (s.complete) return false;
    return now - s.fetchedAt > PARTIAL_REFRESH_SEC;
  });
  const needPositions = !opts.store.positionsFetchedAt() || now - opts.store.positionsFetchedAt()! > POSITIONS_REFRESH_SEC;
  const total = due.length + (needPositions ? 1 : 0);
  let done = 0;
  let remaining: number | null = null;
  let positionsUpdated = false;

  try {
    if (needPositions) {
      opts.onProgress?.({ bracket: opts.bracket, done, total, step: 'Позиции героев (про-матчи, 90 дней)' });
      const res = await explorer<{ hero: number; pos: number; games: number }>(opts.get, SQL.positions(now - 90 * 86400), base);
      opts.store.storePositions(
        res.rows.map((r) => ({ hero: Number(r.hero), pos: Number(r.pos), games: Number(r.games) })),
        'opendota:explorer:player_matches',
      );
      remaining = res.remainingDay;
      positionsUpdated = true;
      done++;
    }
    // Newest days first: the most relevant data arrives first if the user stops early.
    for (const day of [...due].sort((a, b) => b - a)) {
      const label = new Date(day * 1000).toISOString().slice(0, 10);
      opts.onProgress?.({ bracket: opts.bracket, done, total, step: `Матчи за ${label}` });
      const data = await fetchDay(opts.get, day, opts.bracket, base);
      // A day is final once it ended more than 2 hours ago (late matches are still being recorded).
      const complete = day < today && now - (day + 86400) > 2 * 3600;
      opts.store.storeDay(opts.patch, opts.bracket, day, data, complete, 'opendota:explorer:public_matches', now);
      done++;
      if (opts.delayMs) await delay(opts.delayMs);
    }
  } catch (e) {
    if (e instanceof RateLimitedError) {
      return { fetchedDays: done - (positionsUpdated ? 1 : 0), skippedDays: total - done, positionsUpdated, remainingDailyRequests: 0, stoppedReason: e.message };
    }
    throw e;
  }
  opts.onProgress?.({ bracket: opts.bracket, done: total, total, step: 'Готово' });
  return { fetchedDays: due.length, skippedDays: 0, positionsUpdated, remainingDailyRequests: remaining, stoppedReason: null };
}
