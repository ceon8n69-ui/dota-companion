import { RANK_BRACKETS, type RankBracket } from './types';

/**
 * Draft statistics from the OpenDota Explorer (read-only SQL over public match data).
 * Public ranked All Pick matches are aggregated per UTC day so results can be cached and summed
 * locally for any patch window. Positions come from parsed pro matches (lane + last-hit rank).
 */

export const OPENDOTA_API = 'https://api.opendota.com/api';

export interface HttpResult {
  status: number;
  json: unknown;
  remainingMinute: number | null;
  remainingDay: number | null;
}
export type HttpGet = (url: string) => Promise<HttpResult>;

export interface DayRow {
  heroes: Array<{ hero: number; games: number; wins: number }>;
  matchups: Array<{ a: number; b: number; games: number; aWins: number }>;
  synergy: Array<{ a: number; b: number; games: number; aWins: number }>;
}

const RANKED = 'lobby_type = 7 AND game_mode = 22';

export function bracketRange(b: RankBracket): { min: number; max: number } {
  const r = RANK_BRACKETS.find((x) => x.id === b)!;
  return { min: r.min, max: r.max };
}

function filter(dayStart: number, b: RankBracket): string {
  const { min, max } = bracketRange(b);
  const start = Math.floor(dayStart);
  return `start_time >= ${start} AND start_time < ${start + 86400} AND ${RANKED} AND avg_rank_tier >= ${min} AND avg_rank_tier <= ${max}`;
}

export const SQL = {
  heroes: (dayStart: number, b: RankBracket) =>
    `SELECT h::int AS hero, count(*)::int AS games, sum(w::int)::int AS wins FROM (
  SELECT x AS h, radiant_win AS w FROM public_matches, unnest(radiant_team) x WHERE ${filter(dayStart, b)}
  UNION ALL SELECT x, NOT radiant_win FROM public_matches, unnest(dire_team) x WHERE ${filter(dayStart, b)}
) t GROUP BY h`,
  matchups: (dayStart: number, b: RankBracket) =>
    `WITH m AS (SELECT radiant_team r, dire_team d, radiant_win w FROM public_matches WHERE ${filter(dayStart, b)})
SELECT a::int AS a, b::int AS b, count(*)::int AS games, sum(w::int)::int AS a_wins FROM (
  SELECT x a, y b, w FROM m, unnest(r) x, unnest(d) y
  UNION ALL SELECT y, x, NOT w FROM m, unnest(r) x, unnest(d) y
) t GROUP BY a, b`,
  synergy: (dayStart: number, b: RankBracket) =>
    `WITH m AS (SELECT radiant_team r, dire_team d, radiant_win w FROM public_matches WHERE ${filter(dayStart, b)})
SELECT a::int AS a, b::int AS b, count(*)::int AS games, sum(w::int)::int AS a_wins FROM (
  SELECT x a, y b, w FROM m, unnest(r) x, unnest(r) y WHERE x < y
  UNION ALL SELECT x, y, NOT w FROM m, unnest(d) x, unnest(d) y WHERE x < y
) t GROUP BY a, b`,
  positions: (sinceUnix: number) =>
    `WITH p AS (
  SELECT pm.hero_id, pm.lane_role, row_number() OVER (PARTITION BY pm.match_id, (pm.player_slot < 128), pm.lane_role ORDER BY pm.last_hits DESC) rk
  FROM matches m JOIN player_matches pm USING (match_id)
  WHERE m.start_time > ${Math.floor(sinceUnix)} AND pm.lane_role IS NOT NULL AND pm.last_hits IS NOT NULL)
SELECT hero_id::int AS hero, CASE WHEN lane_role = 2 THEN 2 WHEN lane_role = 1 AND rk = 1 THEN 1 WHEN lane_role = 1 THEN 5
  WHEN lane_role = 3 AND rk = 1 THEN 3 ELSE 4 END AS pos, count(*)::int AS games
FROM p GROUP BY 1, 2`,
};

export class RateLimitedError extends Error {}

export async function explorer<T>(get: HttpGet, sql: string, base = OPENDOTA_API): Promise<{ rows: T[]; remainingDay: number | null }> {
  const res = await get(`${base}/explorer?sql=${encodeURIComponent(sql)}`);
  if (res.status === 429) throw new RateLimitedError('OpenDota: превышен лимит запросов, попробуйте позже');
  const body = res.json as { rows?: T[]; err?: string | null } | null;
  if (res.status !== 200 || !body || body.err) {
    throw new Error(`OpenDota Explorer: ${body?.err ?? `HTTP ${res.status}`}`);
  }
  return { rows: body.rows ?? [], remainingDay: res.remainingDay };
}

export async function fetchDay(get: HttpGet, dayStart: number, b: RankBracket, base = OPENDOTA_API): Promise<DayRow> {
  const heroes = await explorer<{ hero: number; games: number; wins: number }>(get, SQL.heroes(dayStart, b), base);
  const matchups = await explorer<{ a: number; b: number; games: number; a_wins: number }>(get, SQL.matchups(dayStart, b), base);
  const synergy = await explorer<{ a: number; b: number; games: number; a_wins: number }>(get, SQL.synergy(dayStart, b), base);
  const num = (v: unknown) => Number(v) || 0;
  return {
    heroes: heroes.rows.map((r) => ({ hero: num(r.hero), games: num(r.games), wins: num(r.wins) })).filter((r) => r.hero > 0),
    matchups: matchups.rows.map((r) => ({ a: num(r.a), b: num(r.b), games: num(r.games), aWins: num(r.a_wins) })).filter((r) => r.a > 0 && r.b > 0),
    synergy: synergy.rows.map((r) => ({ a: num(r.a), b: num(r.b), games: num(r.games), aWins: num(r.a_wins) })).filter((r) => r.a > 0 && r.b > 0),
  };
}

export function utcDayStart(unix: number): number {
  return Math.floor(unix / 86400) * 86400;
}

/** Days to cover for a patch: from max(patch start, now − maxDays) to today, as UTC day starts. */
export function daysForPatch(patchStartUnix: number, nowUnix: number, maxDays = 21): number[] {
  const first = utcDayStart(Math.max(patchStartUnix, nowUnix - maxDays * 86400));
  const last = utcDayStart(nowUnix);
  const days: number[] = [];
  for (let d = first; d <= last; d += 86400) days.push(d);
  return days;
}
