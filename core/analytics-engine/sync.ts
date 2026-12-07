import type { HttpGet } from '../draft-engine/opendota';
import { fetchMatchDetail, fetchPlayerMatches, normalizeProfile, type PlayerProfile } from './opendota';
import type { MatchDetail, PlayerMatch } from './types';

export interface MatchStore {
  lastStartTime(accountId: number): number | null;
  upsertMatches(list: PlayerMatch[], now: number): number;
  saveProfile(p: PlayerProfile, now: number, synced: boolean): void;
  matchesWithoutDetails(accountId: number, limit: number): number[];
  saveDetail(d: MatchDetail, now: number): void;
}

export interface MatchSyncProgress {
  step: 'profile' | 'matches' | 'details' | 'done';
  done: number;
  total: number;
}

export interface MatchSyncResult {
  accountId: number;
  profile: PlayerProfile;
  received: number;
  added: number;
  details: number;
  detailErrors: number;
  /** Set when the sync finished but something limits the data (private history, rate limit). */
  warning: string | null;
}

export const PRIVATE_HISTORY_HINT =
  'OpenDota не вернул ни одного матча. Включите в настройках Dota 2 «Expose Public Match Data» (общедоступные данные матчей), сыграйте матч и повторите импорт.';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function syncPlayerMatches(opts: {
  get: HttpGet;
  base: string;
  accountId: number;
  store: MatchStore;
  detailLimit: number;
  delayMs: number;
  onProgress?: (p: MatchSyncProgress) => void;
  now?: () => number;
}): Promise<MatchSyncResult> {
  const now = opts.now ?? (() => Math.floor(Date.now() / 1000));
  const { get, base, accountId, store } = opts;
  opts.onProgress?.({ step: 'profile', done: 0, total: 1 });
  const res = await get(`${base}/players/${accountId}`);
  if (res.status === 429) throw new Error('OpenDota: превышен лимит запросов, попробуйте через минуту');
  if (res.status !== 200) throw new Error(`OpenDota вернул статус ${res.status}`);
  const profile = normalizeProfile(res.json, accountId);
  if (!profile.exists) throw new Error(`Аккаунт ${accountId} не найден в OpenDota. Проверьте SteamID.`);

  opts.onProgress?.({ step: 'matches', done: 0, total: 1 });
  const last = store.lastStartTime(accountId);
  const days = last ? Math.ceil((now() - last) / 86400) + 1 : null;
  const list = await fetchPlayerMatches(get, base, accountId, days);
  const added = store.upsertMatches(list, now());
  store.saveProfile(profile, now(), true);
  let warning: string | null = last === null && list.length === 0 ? PRIVATE_HISTORY_HINT : null;

  const ids = store.matchesWithoutDetails(accountId, opts.detailLimit);
  let details = 0;
  let detailErrors = 0;
  for (let i = 0; i < ids.length; i++) {
    opts.onProgress?.({ step: 'details', done: i, total: ids.length });
    if (i > 0 && opts.delayMs > 0) await sleep(opts.delayMs);
    try {
      store.saveDetail(await fetchMatchDetail(get, base, ids[i]), now());
      details += 1;
    } catch (e) {
      detailErrors += 1;
      if (/лимит/.test((e as Error).message)) {
        warning = 'Лимит запросов OpenDota исчерпан — остальные детали матчей загрузятся при следующем импорте.';
        break;
      }
    }
  }
  opts.onProgress?.({ step: 'done', done: ids.length, total: ids.length });
  return { accountId, profile, received: list.length, added, details, detailErrors, warning };
}
