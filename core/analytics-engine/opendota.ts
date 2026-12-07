/**
 * OpenDota player endpoints (field names from the OpenDota API source: player_caches columns
 * and MatchResponse). Matches are only available when the player has
 * "Expose Public Match Data" enabled in the Dota 2 client.
 */
import type { HttpGet } from '../draft-engine/opendota';
import type { BenchmarkValue, DetailPlayer, MatchDetail, PlayerMatch } from './types';

export const STEAM64_BASE = 76561197960265728n;

/** Columns requested from /players/{id}/matches (all exist in OpenDota player_caches). */
export const PLAYER_MATCH_FIELDS = [
  'hero_id',
  'start_time',
  'duration',
  'game_mode',
  'lobby_type',
  'kills',
  'deaths',
  'assists',
  'gold_per_min',
  'xp_per_min',
  'last_hits',
  'denies',
  'hero_damage',
  'tower_damage',
  'hero_healing',
  'level',
  'lane_role',
  'is_roaming',
  'party_size',
  'average_rank',
  'leaver_status',
  'item_0',
  'item_1',
  'item_2',
  'item_3',
  'item_4',
  'item_5',
  'item_neutral',
  'purchase',
  'purchase_time',
  'heroes',
] as const;

/**
 * Accepts a 32-bit Dota account id, a SteamID64 or a steamcommunity.com/profiles/… link.
 * Returns null for inputs that need a lookup (custom /id/ links) — the caller resolves those first.
 */
export function toAccountId(input: string | number): number | null {
  const s = String(input).trim();
  const fromUrl = /profiles\/(\d{17})/.exec(s);
  const digits = fromUrl ? fromUrl[1] : /^\d+$/.test(s) ? s : null;
  if (!digits) return null;
  if (digits.length === 17) {
    const id = BigInt(digits) - STEAM64_BASE;
    return id > 0n && id < 2n ** 32n ? Number(id) : null;
  }
  const n = Number(digits);
  return Number.isSafeInteger(n) && n > 0 && n < 2 ** 32 ? n : null;
}

export const isRadiantSlot = (slot: number) => slot < 128;

export function playerMatchesUrl(base: string, accountId: number, days: number | null): string {
  const q = new URLSearchParams();
  for (const f of PLAYER_MATCH_FIELDS) q.append('project', f);
  if (days !== null) q.set('date', String(days));
  return `${base}/players/${accountId}/matches?${q.toString()}`;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const int = (v: unknown, d = 0): number => num(v) ?? d;
const record = (v: unknown): Record<string, number> | null => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(v)) if (typeof x === 'number') out[k] = x;
  return out;
};
const itemIds = (raw: Record<string, unknown>, keys: string[]) =>
  keys.map((k) => num(raw[k])).filter((x): x is number => x !== null && x > 0);

export function normalizePlayerMatch(raw: Record<string, unknown>, accountId: number): PlayerMatch | null {
  const matchId = num(raw.match_id);
  const slot = num(raw.player_slot);
  const heroId = num(raw.hero_id);
  if (matchId === null || slot === null || !heroId) return null;
  const isRadiant = isRadiantSlot(slot);
  const radiantWin = typeof raw.radiant_win === 'boolean' ? raw.radiant_win : null;
  const allies: number[] = [];
  const enemies: number[] = [];
  if (raw.heroes && typeof raw.heroes === 'object') {
    for (const [k, v] of Object.entries(raw.heroes as Record<string, { hero_id?: number }>)) {
      const s = Number(k);
      const h = v?.hero_id;
      if (!h || s === slot) continue;
      (isRadiantSlot(s) === isRadiant ? allies : enemies).push(h);
    }
  }
  return {
    accountId,
    matchId,
    playerSlot: slot,
    isRadiant,
    won: radiantWin === null ? null : radiantWin === isRadiant,
    heroId,
    startTime: int(raw.start_time),
    duration: int(raw.duration),
    gameMode: num(raw.game_mode),
    lobbyType: num(raw.lobby_type),
    kills: int(raw.kills),
    deaths: int(raw.deaths),
    assists: int(raw.assists),
    gpm: num(raw.gold_per_min),
    xpm: num(raw.xp_per_min),
    lastHits: num(raw.last_hits),
    denies: num(raw.denies),
    heroDamage: num(raw.hero_damage),
    towerDamage: num(raw.tower_damage),
    heroHealing: num(raw.hero_healing),
    level: num(raw.level),
    laneRole: num(raw.lane_role),
    isRoaming: typeof raw.is_roaming === 'boolean' ? raw.is_roaming : null,
    partySize: num(raw.party_size),
    averageRank: num(raw.average_rank),
    leaverStatus: num(raw.leaver_status),
    items: itemIds(raw, ['item_0', 'item_1', 'item_2', 'item_3', 'item_4', 'item_5']),
    neutralItem: num(raw.item_neutral) || null,
    purchase: record(raw.purchase),
    purchaseTime: record(raw.purchase_time),
    allies,
    enemies,
    position: null,
    hasDetails: false,
  };
}

function benchmarks(v: unknown): Record<string, BenchmarkValue> | null {
  if (!v || typeof v !== 'object') return null;
  const out: Record<string, BenchmarkValue> = {};
  for (const [k, x] of Object.entries(v as Record<string, { raw?: unknown; pct?: unknown }>)) {
    out[k] = { raw: num(x?.raw), pct: num(x?.pct) };
  }
  return Object.keys(out).length ? out : null;
}

export function normalizeMatchDetail(raw: Record<string, unknown>): MatchDetail | null {
  const matchId = num(raw.match_id);
  if (matchId === null || !Array.isArray(raw.players)) return null;
  const players: DetailPlayer[] = (raw.players as Array<Record<string, unknown>>).map((p) => {
    const slot = int(p.player_slot);
    const log = Array.isArray(p.purchase_log)
      ? (p.purchase_log as Array<{ time?: unknown; key?: unknown }>)
          .filter((e) => typeof e.key === 'string' && typeof e.time === 'number')
          .map((e) => ({ time: e.time as number, key: e.key as string }))
      : null;
    return {
      slot,
      accountId: num(p.account_id),
      name: typeof p.personaname === 'string' ? p.personaname : null,
      heroId: int(p.hero_id),
      isRadiant: isRadiantSlot(slot),
      kills: int(p.kills),
      deaths: int(p.deaths),
      assists: int(p.assists),
      gpm: num(p.gold_per_min),
      xpm: num(p.xp_per_min),
      lastHits: num(p.last_hits),
      denies: num(p.denies),
      heroDamage: num(p.hero_damage),
      towerDamage: num(p.tower_damage),
      heroHealing: num(p.hero_healing),
      netWorth: num(p.net_worth) ?? num(p.total_gold),
      level: num(p.level),
      items: itemIds(p, ['item_0', 'item_1', 'item_2', 'item_3', 'item_4', 'item_5']),
      backpack: itemIds(p, ['backpack_0', 'backpack_1', 'backpack_2']),
      neutralItem: num(p.item_neutral) || null,
      laneRole: num(p.lane_role),
      position: num(p.position_est),
      rankTier: num(p.rank_tier),
      purchaseLog: log && log.length ? log : null,
      abilityUpgrades: Array.isArray(p.ability_upgrades_arr) ? (p.ability_upgrades_arr as unknown[]).filter((x): x is number => typeof x === 'number') : null,
      benchmarks: benchmarks(p.benchmarks),
    };
  });
  const parsed = typeof raw.version === 'number' || players.some((p) => p.purchaseLog !== null);
  return {
    matchId,
    parsed,
    patch: num(raw.patch),
    radiantWin: typeof raw.radiant_win === 'boolean' ? raw.radiant_win : null,
    duration: int(raw.duration),
    startTime: int(raw.start_time),
    gameMode: num(raw.game_mode),
    lobbyType: num(raw.lobby_type),
    radiantScore: num(raw.radiant_score),
    direScore: num(raw.dire_score),
    radiantGoldAdv: Array.isArray(raw.radiant_gold_adv) ? (raw.radiant_gold_adv as unknown[]).filter((x): x is number => typeof x === 'number') : null,
    players,
  };
}

export interface PlayerProfile {
  accountId: number;
  name: string | null;
  avatar: string | null;
  rankTier: number | null;
  /** OpenDota knows the account but match data is hidden in the Dota client. */
  exists: boolean;
}

export function normalizeProfile(raw: unknown, accountId: number): PlayerProfile {
  const r = (raw ?? {}) as { profile?: { personaname?: string; avatarfull?: string; avatarmedium?: string }; rank_tier?: number };
  return {
    accountId,
    name: r.profile?.personaname ?? null,
    avatar: r.profile?.avatarfull ?? r.profile?.avatarmedium ?? null,
    rankTier: typeof r.rank_tier === 'number' ? r.rank_tier : null,
    exists: !!r.profile,
  };
}

export async function fetchPlayerMatches(get: HttpGet, base: string, accountId: number, days: number | null): Promise<PlayerMatch[]> {
  const res = await get(playerMatchesUrl(base, accountId, days));
  if (res.status === 429) throw new Error('OpenDota: превышен лимит запросов, попробуйте через минуту');
  if (res.status !== 200 || !Array.isArray(res.json)) throw new Error(`OpenDota вернул статус ${res.status}`);
  return (res.json as Array<Record<string, unknown>>).map((r) => normalizePlayerMatch(r, accountId)).filter((m): m is PlayerMatch => m !== null);
}

export async function fetchMatchDetail(get: HttpGet, base: string, matchId: number): Promise<MatchDetail> {
  const res = await get(`${base}/matches/${matchId}`);
  if (res.status === 429) throw new Error('OpenDota: превышен лимит запросов, попробуйте через минуту');
  if (res.status === 404) throw new Error('Матч не найден в OpenDota');
  if (res.status !== 200 || !res.json) throw new Error(`OpenDota вернул статус ${res.status}`);
  const d = normalizeMatchDetail(res.json as Record<string, unknown>);
  if (!d) throw new Error('OpenDota вернул неполные данные матча');
  return d;
}

/** Apply detail-only facts (position) back onto the player's match row. */
export function enrichFromDetail(m: PlayerMatch, d: MatchDetail): PlayerMatch {
  const me = d.players.find((p) => p.slot === m.playerSlot);
  return { ...m, position: me?.position ?? m.position, laneRole: m.laneRole ?? me?.laneRole ?? null, hasDetails: true };
}
