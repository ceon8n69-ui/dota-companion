import type { DayRow } from '../../core/draft-engine/opendota';
import type { DraftStats, HeroMeta, RankBracket } from '../../core/draft-engine/types';
import type { AppDb } from '../client';

export interface StoredDay {
  day: number;
  matches: number;
  complete: boolean;
  fetchedAt: number;
}

export function currentPatch(db: AppDb): { name: string; releasedAt: number } | null {
  const row = db.$client
    .prepare(`SELECT name, released_at AS releasedAt FROM patches WHERE released_at IS NOT NULL ORDER BY released_at DESC LIMIT 1`)
    .get() as { name: string; releasedAt: number } | undefined;
  return row ?? null;
}

export function storedDays(db: AppDb, patch: string, bracket: RankBracket): StoredDay[] {
  return (
    db.$client
      .prepare(
        `SELECT day, matches, complete, fetched_at AS fetchedAt FROM draft_stat_days WHERE patch = ? AND bracket = ? ORDER BY day`,
      )
      .all(patch, bracket) as Array<Omit<StoredDay, 'complete'> & { complete: number }>
  ).map((r) => ({ ...r, complete: !!r.complete }));
}

/** Replace one day of aggregates atomically. */
export function storeDay(
  db: AppDb,
  patch: string,
  bracket: RankBracket,
  day: number,
  data: DayRow,
  complete: boolean,
  source: string,
  fetchedAt: number = Math.floor(Date.now() / 1000),
): void {
  const c = db.$client;
  c.transaction(() => {
    for (const t of ['draft_hero_stats', 'draft_matchups', 'draft_synergy']) {
      c.prepare(`DELETE FROM ${t} WHERE patch = ? AND bracket = ? AND day = ?`).run(patch, bracket, day);
    }
    const h = c.prepare(`INSERT INTO draft_hero_stats (patch, bracket, day, hero_id, games, wins) VALUES (?, ?, ?, ?, ?, ?)`);
    for (const r of data.heroes) h.run(patch, bracket, day, r.hero, r.games, r.wins);
    const m = c.prepare(`INSERT INTO draft_matchups (patch, bracket, day, hero_a, hero_b, games, a_wins) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const r of data.matchups) m.run(patch, bracket, day, r.a, r.b, r.games, r.aWins);
    const s = c.prepare(`INSERT INTO draft_synergy (patch, bracket, day, hero_a, hero_b, games, a_wins) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const r of data.synergy) s.run(patch, bracket, day, Math.min(r.a, r.b), Math.max(r.a, r.b), r.games, r.aWins);
    const matches = Math.round(data.heroes.reduce((a, r) => a + r.games, 0) / 10);
    c.prepare(
      `INSERT INTO draft_stat_days (patch, bracket, day, matches, complete, fetched_at, source) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(patch, bracket, day) DO UPDATE SET matches = excluded.matches, complete = excluded.complete,
         fetched_at = excluded.fetched_at, source = excluded.source`,
    ).run(patch, bracket, day, matches, complete ? 1 : 0, fetchedAt, source);
  })();
}

/** Drop aggregates of previous patches (they no longer describe the game). */
export function pruneOtherPatches(db: AppDb, patch: string): void {
  for (const t of ['draft_stat_days', 'draft_hero_stats', 'draft_matchups', 'draft_synergy']) {
    db.$client.prepare(`DELETE FROM ${t} WHERE patch <> ?`).run(patch);
  }
}

export function storePositions(db: AppDb, rows: Array<{ hero: number; pos: number; games: number }>, source: string): void {
  db.$client.transaction(() => {
    db.$client.prepare(`DELETE FROM hero_positions`).run();
    const ins = db.$client.prepare(
      `INSERT INTO hero_positions (hero_id, position, games, fetched_at, source) VALUES (?, ?, ?, unixepoch(), ?)`,
    );
    for (const r of rows) if (r.pos >= 1 && r.pos <= 5) ins.run(r.hero, r.pos, r.games, source);
  })();
}

export function positionsFetchedAt(db: AppDb): number | null {
  const r = db.$client.prepare(`SELECT max(fetched_at) AS t FROM hero_positions`).get() as { t: number | null };
  return r.t;
}

export function loadDraftStats(db: AppDb, patch: string, bracket: RankBracket): DraftStats {
  const c = db.$client;
  const heroes = new Map<number, { games: number; wins: number }>();
  for (const r of c
    .prepare(`SELECT hero_id AS id, sum(games) AS g, sum(wins) AS w FROM draft_hero_stats WHERE patch = ? AND bracket = ? GROUP BY hero_id`)
    .all(patch, bracket) as Array<{ id: number; g: number; w: number }>)
    heroes.set(r.id, { games: r.g, wins: r.w });

  const matchups = new Map<string, { games: number; wins: number }>();
  for (const r of c
    .prepare(
      `SELECT hero_a AS a, hero_b AS b, sum(games) AS g, sum(a_wins) AS w FROM draft_matchups WHERE patch = ? AND bracket = ? GROUP BY hero_a, hero_b`,
    )
    .all(patch, bracket) as Array<{ a: number; b: number; g: number; w: number }>)
    matchups.set(`${r.a}:${r.b}`, { games: r.g, wins: r.w });

  const synergy = new Map<string, { games: number; wins: number }>();
  for (const r of c
    .prepare(
      `SELECT hero_a AS a, hero_b AS b, sum(games) AS g, sum(a_wins) AS w FROM draft_synergy WHERE patch = ? AND bracket = ? GROUP BY hero_a, hero_b`,
    )
    .all(patch, bracket) as Array<{ a: number; b: number; g: number; w: number }>)
    synergy.set(`${r.a}:${r.b}`, { games: r.g, wins: r.w });

  const positions = new Map<number, number[]>();
  for (const r of c.prepare(`SELECT hero_id AS id, position AS p, games AS g FROM hero_positions`).all() as Array<{
    id: number;
    p: number;
    g: number;
  }>) {
    const arr = positions.get(r.id) ?? [0, 0, 0, 0, 0, 0];
    arr[r.p] += r.g;
    positions.set(r.id, arr);
  }

  const days = c
    .prepare(`SELECT count(*) AS n, coalesce(sum(matches), 0) AS m FROM draft_stat_days WHERE patch = ? AND bracket = ?`)
    .get(patch, bracket) as { n: number; m: number };
  return { patch, bracket, matches: days.m, days: days.n, heroes, matchups, synergy, positions };
}

export function heroMetas(db: AppDb): HeroMeta[] {
  return (
    db.$client.prepare(`SELECT id, localized_name AS name, roles FROM heroes ORDER BY localized_name`).all() as Array<{
      id: number;
      name: string;
      roles: string;
    }>
  ).map((h) => ({ id: h.id, name: h.name, roles: JSON.parse(h.roles) as string[] }));
}
