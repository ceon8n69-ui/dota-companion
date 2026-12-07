import { enrichFromDetail, type PlayerProfile } from '../../core/analytics-engine/opendota';
import type { ItemRef, MatchDetail, PlayerMatch } from '../../core/analytics-engine/types';
import type { AppDb } from '../client';

export interface StoredProfile extends PlayerProfile {
  lastSyncAt: number | null;
  fetchedAt: number;
}

export function getProfile(db: AppDb, accountId: number): StoredProfile | null {
  const r = db.$client
    .prepare(`SELECT account_id AS accountId, name, avatar, rank_tier AS rankTier, last_sync_at AS lastSyncAt, fetched_at AS fetchedAt FROM player_profiles WHERE account_id = ?`)
    .get(accountId) as Omit<StoredProfile, 'exists'> | undefined;
  return r ? { ...r, exists: true } : null;
}

export function saveProfile(db: AppDb, p: PlayerProfile, now: number, synced: boolean): void {
  db.$client
    .prepare(
      `INSERT INTO player_profiles (account_id, name, avatar, rank_tier, last_sync_at, fetched_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(account_id) DO UPDATE SET name = COALESCE(excluded.name, name), avatar = COALESCE(excluded.avatar, avatar),
         rank_tier = COALESCE(excluded.rank_tier, rank_tier), last_sync_at = COALESCE(excluded.last_sync_at, last_sync_at), fetched_at = excluded.fetched_at`,
    )
    .run(p.accountId, p.name, p.avatar, p.rankTier, synced ? now : null, now);
}

/** Inserts new matches and refreshes known ones without losing detail-derived fields. Returns the number of new rows. */
export function upsertMatches(db: AppDb, list: PlayerMatch[], now: number): number {
  const c = db.$client;
  const existing = c.prepare(`SELECT data FROM player_matches WHERE account_id = ? AND match_id = ?`);
  const write = c.prepare(
    `INSERT INTO player_matches (account_id, match_id, hero_id, start_time, won, lobby_type, has_details, data, imported_at)
     VALUES (@accountId, @matchId, @heroId, @startTime, @won, @lobbyType, @hasDetails, @data, @now)
     ON CONFLICT(account_id, match_id) DO UPDATE SET hero_id = excluded.hero_id, start_time = excluded.start_time, won = excluded.won,
       lobby_type = excluded.lobby_type, has_details = excluded.has_details, data = excluded.data`,
  );
  let added = 0;
  c.transaction(() => {
    for (const m of list) {
      const prev = existing.get(m.accountId, m.matchId) as { data: string } | undefined;
      let row = m;
      if (prev) {
        const old = JSON.parse(prev.data) as PlayerMatch;
        row = { ...m, position: m.position ?? old.position, laneRole: m.laneRole ?? old.laneRole, hasDetails: m.hasDetails || old.hasDetails };
      } else added += 1;
      write.run({
        accountId: row.accountId,
        matchId: row.matchId,
        heroId: row.heroId,
        startTime: row.startTime,
        won: row.won === null ? null : row.won ? 1 : 0,
        lobbyType: row.lobbyType,
        hasDetails: row.hasDetails ? 1 : 0,
        data: JSON.stringify(row),
        now,
      });
    }
  })();
  return added;
}

export function lastStartTime(db: AppDb, accountId: number): number | null {
  const r = db.$client.prepare(`SELECT MAX(start_time) AS t FROM player_matches WHERE account_id = ?`).get(accountId) as { t: number | null };
  return r.t;
}

export function countMatches(db: AppDb, accountId: number): { total: number; detailed: number } {
  return db.$client
    .prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(has_details), 0) AS detailed FROM player_matches WHERE account_id = ?`)
    .get(accountId) as { total: number; detailed: number };
}

export interface MatchQuery {
  heroId?: number | null;
  won?: boolean | null;
  limit: number;
  offset: number;
}

export function listMatches(db: AppDb, accountId: number, q: MatchQuery): { total: number; rows: PlayerMatch[] } {
  const where = ['account_id = @accountId'];
  if (q.heroId) where.push('hero_id = @heroId');
  if (q.won !== null && q.won !== undefined) where.push('won = @won');
  const params = { accountId, heroId: q.heroId ?? null, won: q.won === null || q.won === undefined ? null : q.won ? 1 : 0, limit: q.limit, offset: q.offset };
  const w = where.join(' AND ');
  const total = (db.$client.prepare(`SELECT COUNT(*) AS n FROM player_matches WHERE ${w}`).get(params) as { n: number }).n;
  const rows = db.$client.prepare(`SELECT data FROM player_matches WHERE ${w} ORDER BY start_time DESC LIMIT @limit OFFSET @offset`).all(params) as Array<{ data: string }>;
  return { total, rows: rows.map((r) => JSON.parse(r.data) as PlayerMatch) };
}

export function allMatches(db: AppDb, accountId: number): PlayerMatch[] {
  return (db.$client.prepare(`SELECT data FROM player_matches WHERE account_id = ? ORDER BY start_time DESC`).all(accountId) as Array<{ data: string }>).map(
    (r) => JSON.parse(r.data) as PlayerMatch,
  );
}

export function getMatch(db: AppDb, accountId: number, matchId: number): PlayerMatch | null {
  const r = db.$client.prepare(`SELECT data FROM player_matches WHERE account_id = ? AND match_id = ?`).get(accountId, matchId) as { data: string } | undefined;
  return r ? (JSON.parse(r.data) as PlayerMatch) : null;
}

export function matchesWithoutDetails(db: AppDb, accountId: number, limit: number): number[] {
  return (
    db.$client
      .prepare(`SELECT match_id AS id FROM player_matches WHERE account_id = ? AND has_details = 0 ORDER BY start_time DESC LIMIT ?`)
      .all(accountId, limit) as Array<{ id: number }>
  ).map((r) => r.id);
}

/** Stores a match payload and copies detail-only facts onto every tracked player's row of that match. */
export function saveDetail(db: AppDb, d: MatchDetail, now: number): void {
  const c = db.$client;
  c.transaction(() => {
    c.prepare(
      `INSERT INTO match_details (match_id, parsed, data, fetched_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(match_id) DO UPDATE SET parsed = excluded.parsed, data = excluded.data, fetched_at = excluded.fetched_at`,
    ).run(d.matchId, d.parsed ? 1 : 0, JSON.stringify(d), now);
    const rows = c.prepare(`SELECT data FROM player_matches WHERE match_id = ?`).all(d.matchId) as Array<{ data: string }>;
    const upd = c.prepare(`UPDATE player_matches SET data = ?, has_details = 1 WHERE account_id = ? AND match_id = ?`);
    for (const r of rows) {
      const m = enrichFromDetail(JSON.parse(r.data) as PlayerMatch, d);
      upd.run(JSON.stringify(m), m.accountId, m.matchId);
    }
  })();
}

export function getDetail(db: AppDb, matchId: number): { detail: MatchDetail; fetchedAt: number } | null {
  const r = db.$client.prepare(`SELECT data, fetched_at AS fetchedAt FROM match_details WHERE match_id = ?`).get(matchId) as
    | { data: string; fetchedAt: number }
    | undefined;
  return r ? { detail: JSON.parse(r.data) as MatchDetail, fetchedAt: r.fetchedAt } : null;
}

export function detailsForAccount(db: AppDb, accountId: number): Map<number, MatchDetail> {
  const rows = db.$client
    .prepare(`SELECT d.match_id AS id, d.data FROM match_details d JOIN player_matches m ON m.match_id = d.match_id WHERE m.account_id = ?`)
    .all(accountId) as Array<{ id: number; data: string }>;
  return new Map(rows.map((r) => [r.id, JSON.parse(r.data) as MatchDetail]));
}

export function clearAccount(db: AppDb, accountId: number): void {
  const c = db.$client;
  c.transaction(() => {
    c.prepare(`DELETE FROM match_details WHERE match_id IN (SELECT match_id FROM player_matches WHERE account_id = ?)
      AND match_id NOT IN (SELECT match_id FROM player_matches WHERE account_id != ?)`).run(accountId, accountId);
    c.prepare(`DELETE FROM player_matches WHERE account_id = ?`).run(accountId);
    c.prepare(`DELETE FROM player_profiles WHERE account_id = ?`).run(accountId);
  })();
}

export function itemRefs(db: AppDb): Map<number, ItemRef> {
  const rows = db.$client.prepare(`SELECT id, key, name, cost FROM items`).all() as ItemRef[];
  return new Map(rows.map((r) => [r.id, r]));
}

export function heroNames(db: AppDb): Map<number, string> {
  const rows = db.$client.prepare(`SELECT id, localized_name AS name FROM heroes`).all() as Array<{ id: number; name: string }>;
  return new Map(rows.map((r) => [r.id, r.name]));
}
