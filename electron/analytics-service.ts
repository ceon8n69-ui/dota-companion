import { net } from 'electron';
import { buildCoachReport } from '../core/analytics-engine/coach';
import { fetchMatchDetail, STEAM64_BASE, toAccountId } from '../core/analytics-engine/opendota';
import { compareMatches, summarize } from '../core/analytics-engine/stats';
import { syncPlayerMatches, type MatchSyncProgress, type MatchSyncResult } from '../core/analytics-engine/sync';
import type { StatsFilter } from '../core/analytics-engine/types';
import { resolveSteamId } from '../core/cosmetics-engine/steam-inventory';
import type { MatchesStatus, MatchView } from '../core/contracts/api';
import { OPENDOTA_API } from '../core/draft-engine/opendota';
import type { AppDb } from '../database/client';
import { abilityIdMap } from '../database/repositories/builds';
import * as repo from '../database/repositories/matches';
import { getSettings, updateSettings } from '../database/repositories/settings';
import { fetchText } from './data-service';
import { httpGet } from './draft-service';
import { logger } from './logger';

const base = () => process.env.OPENDOTA_BASE ?? OPENDOTA_API;
const nowSec = () => Math.floor(Date.now() / 1000);
/** Recent matches whose full details are loaded automatically on every import. */
const DETAIL_LIMIT = Number(process.env.MATCH_DETAIL_LIMIT ?? 40);

let running: Promise<MatchSyncResult> | null = null;

export function currentAccountId(db: AppDb): number | null {
  const s = getSettings(db).steamId;
  return s ? toAccountId(s) : null;
}

export function matchesStatus(db: AppDb): MatchesStatus {
  const steamId = getSettings(db).steamId;
  const accountId = steamId ? toAccountId(steamId) : null;
  const problem = !steamId ? 'Укажите SteamID, ссылку на профиль Steam или ID аккаунта Dota.' : accountId === null ? 'Не удалось распознать SteamID — укажите его заново.' : null;
  if (accountId === null) return { accountId: null, problem, profile: null, total: 0, detailed: 0, syncing: !!running };
  const p = repo.getProfile(db, accountId);
  const c = repo.countMatches(db, accountId);
  return {
    accountId,
    problem: null,
    profile: p ? { name: p.name, avatar: p.avatar, rankTier: p.rankTier, lastSyncAt: p.lastSyncAt } : null,
    total: c.total,
    detailed: c.detailed,
    syncing: !!running,
  };
}

async function resolveAccount(input: string): Promise<number> {
  const direct = toAccountId(input);
  if (direct !== null) return direct;
  const steam64 = await resolveSteamId(input, fetchText);
  const id = toAccountId(steam64);
  if (id === null) throw new Error('Не удалось распознать SteamID');
  return id;
}

export async function syncMatches(db: AppDb, input: string | undefined, onProgress: (p: MatchSyncProgress) => void): Promise<MatchSyncResult> {
  if (running) return running;
  const source = input ?? getSettings(db).steamId;
  if (!source) throw new Error('Укажите SteamID, ссылку на профиль Steam или ID аккаунта Dota.');
  const t0 = Date.now();
  running = (async () => {
    const accountId = await resolveAccount(source);
    const result = await syncPlayerMatches({
      get: httpGet,
      base: base(),
      accountId,
      detailLimit: DETAIL_LIMIT,
      delayMs: Number(process.env.OPENDOTA_DELAY_MS ?? 1100),
      onProgress,
      store: {
        lastStartTime: (id) => repo.lastStartTime(db, id),
        upsertMatches: (list, now) => repo.upsertMatches(db, list, now),
        saveProfile: (p, now, synced) => repo.saveProfile(db, p, now, synced),
        matchesWithoutDetails: (id, limit) => repo.matchesWithoutDetails(db, id, limit),
        saveDetail: (d, now) => repo.saveDetail(db, d, now),
      },
    });
    if (input) updateSettings(db, { steamId: (BigInt(accountId) + STEAM64_BASE).toString() });
    return result;
  })()
    .then((r) => {
      logger.info(`Matches imported for ${r.accountId} in ${Date.now() - t0} ms`, { received: r.received, added: r.added, details: r.details, warning: r.warning });
      return r;
    })
    .catch((e) => {
      logger.error('Match import failed', e);
      throw e;
    })
    .finally(() => {
      running = null;
    });
  return running;
}

function view(db: AppDb, accountId: number, matchId: number): MatchView | null {
  const match = repo.getMatch(db, accountId, matchId);
  if (!match) return null;
  const d = repo.getDetail(db, matchId);
  const abilities: MatchView['abilities'] = {};
  if (d) {
    const map = abilityIdMap(db);
    for (const p of d.detail.players) for (const a of p.abilityUpgrades ?? []) if (map.has(a)) abilities[a] = map.get(a)!;
  }
  return { match, detail: d?.detail ?? null, detailFetchedAt: d?.fetchedAt ?? null, abilities };
}

const requireAccount = (db: AppDb) => {
  const id = currentAccountId(db);
  if (id === null) throw new Error('Сначала импортируйте матчи по SteamID.');
  return id;
};

export const getMatchView = (db: AppDb, matchId: number) => {
  const id = currentAccountId(db);
  return id === null ? null : view(db, id, matchId);
};

export async function fetchDetail(db: AppDb, matchId: number): Promise<MatchView> {
  const accountId = requireAccount(db);
  const d = await fetchMatchDetail(httpGet, base(), matchId);
  repo.saveDetail(db, d, nowSec());
  logger.info(`Match ${matchId} details fetched (parsed: ${d.parsed})`);
  return view(db, accountId, matchId)!;
}

export async function requestParse(matchId: number): Promise<{ requested: boolean; message: string }> {
  const res = await net.fetch(`${base()}/request/${matchId}`, { method: 'POST', headers: { 'User-Agent': 'DotaCompanion' } });
  if (res.status === 429) return { requested: false, message: 'Лимит запросов OpenDota исчерпан, попробуйте позже.' };
  if (!res.ok) return { requested: false, message: `OpenDota вернул статус ${res.status}.` };
  logger.info(`Parse requested for match ${matchId}`);
  return { requested: true, message: 'Разбор запрошен. Обычно он занимает несколько минут — затем обновите детали матча.' };
}

export function clearMatches(db: AppDb): void {
  const id = currentAccountId(db);
  if (id !== null) repo.clearAccount(db, id);
}

export function listMatches(db: AppDb, q: repo.MatchQuery) {
  const id = currentAccountId(db);
  return id === null ? { total: 0, rows: [] } : repo.listMatches(db, id, q);
}

export function analyticsSummary(db: AppDb, filter: StatsFilter) {
  const id = currentAccountId(db);
  if (id === null) return null;
  const all = repo.allMatches(db, id);
  return all.length ? summarize(all, filter, repo.itemRefs(db)) : null;
}

export function analyticsCompare(db: AppDb, a: number, b: number) {
  const id = currentAccountId(db);
  if (id === null) return null;
  const ma = repo.getMatch(db, id, a);
  const mb = repo.getMatch(db, id, b);
  return ma && mb ? { a: ma, b: mb, rows: compareMatches(ma, mb) } : null;
}

export function coachReport(db: AppDb) {
  const id = currentAccountId(db);
  if (id === null) return null;
  const all = repo.allMatches(db, id);
  if (!all.length) return null;
  const names = repo.heroNames(db);
  return buildCoachReport(all, repo.detailsForAccount(db, id), repo.itemRefs(db), (h) => names.get(h) ?? `Герой ${h}`);
}

/** Background refresh: at startup when stale, and a few minutes after a game closes. */
export function maybeAutoSync(db: AppDb, maxAgeSec: number, notify: (r: MatchSyncResult) => void): void {
  const st = matchesStatus(db);
  if (st.accountId === null || running) return;
  const last = st.profile?.lastSyncAt ?? 0;
  if (nowSec() - last < maxAgeSec) return;
  syncMatches(db, undefined, () => undefined)
    .then(notify)
    .catch(() => undefined);
}
