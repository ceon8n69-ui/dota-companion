import { explorer, OPENDOTA_API, type HttpGet } from '../draft-engine/opendota';
import type { ProGame, TimingRow } from './types';

/** Parsed pro games of a hero in the given patches: skill order, purchase log, result. */
export function proGamesSql(heroId: number, patches: string[], limit = 300): string {
  const list = patches.map((p) => `'${p.replace(/[^0-9a-z.]/gi, '')}'`).join(', ');
  return `SELECT pm.ability_upgrades_arr AS skills, pm.purchase_log AS purchases, ((pm.player_slot < 128) = m.radiant_win) AS win
FROM player_matches pm JOIN matches m USING (match_id) JOIN match_patch mp USING (match_id)
WHERE pm.hero_id = ${Math.floor(heroId)} AND mp.patch IN (${list}) AND pm.purchase_log IS NOT NULL
ORDER BY m.start_time DESC LIMIT ${Math.floor(limit)}`;
}

export async function fetchProGames(get: HttpGet, heroId: number, patches: string[], base = OPENDOTA_API): Promise<ProGame[]> {
  const { rows } = await explorer<{ skills: unknown; purchases: unknown; win: unknown }>(get, proGamesSql(heroId, patches), base);
  return rows.map((r) => ({
    win: r.win === true,
    skills: Array.isArray(r.skills) ? r.skills.map(Number).filter(Number.isFinite) : null,
    purchases: Array.isArray(r.purchases)
      ? (r.purchases as Array<{ key?: unknown; time?: unknown }>)
          .filter((p) => typeof p?.key === 'string')
          .map((p) => ({ key: String(p.key), time: Number(p.time) || 0 }))
      : null,
  }));
}

/** Public parsed matches: item timing buckets with win counts. */
export async function fetchItemTimings(get: HttpGet, heroId: number, base = OPENDOTA_API): Promise<TimingRow[]> {
  const res = await get(`${base}/scenarios/itemTimings?hero_id=${Math.floor(heroId)}`);
  if (res.status !== 200 || !Array.isArray(res.json)) throw new Error(`OpenDota itemTimings: HTTP ${res.status}`);
  return (res.json as Array<Record<string, unknown>>)
    .map((r) => ({ item: String(r.item ?? ''), time: Number(r.time) || 0, games: Number(r.games) || 0, wins: Number(r.wins) || 0 }))
    .filter((r) => r.item && r.games > 0);
}
