import { kvGet, kvObj, kvStr, parseKV } from '../kv/parse';
import type { GamePhase, GsiPayload, LiveState } from './types';

export const GSI_CONFIG_NAME = 'gamestate_integration_dotacompanion.cfg';

/** Config Valve's client reads to know where to send game state. */
export function gsiConfigText(port: number, token: string): string {
  return `"Dota Companion"
{
	"uri"		"http://127.0.0.1:${port}/"
	"timeout"	"5.0"
	"buffer"	"0.1"
	"throttle"	"0.5"
	"heartbeat"	"10.0"
	"data"
	{
		"provider"	"1"
		"map"		"1"
		"player"	"1"
		"hero"		"1"
		"abilities"	"1"
		"items"		"1"
	}
	"auth"
	{
		"token"		"${token}"
	}
}
`;
}

const PHASES: Record<string, GamePhase> = {
  DOTA_GAMERULES_STATE_HERO_SELECTION: 'hero_selection',
  DOTA_GAMERULES_STATE_STRATEGY_TIME: 'strategy',
  DOTA_GAMERULES_STATE_TEAM_SHOWCASE: 'strategy',
  DOTA_GAMERULES_STATE_WAIT_FOR_MAP_TO_LOAD: 'pre_game',
  DOTA_GAMERULES_STATE_PRE_GAME: 'pre_game',
  DOTA_GAMERULES_STATE_GAME_IN_PROGRESS: 'in_progress',
  DOTA_GAMERULES_STATE_POST_GAME: 'post_game',
  DOTA_GAMERULES_STATE_DISCONNECT: 'post_game',
  DOTA_GAMERULES_STATE_INIT: 'pre_game',
  DOTA_GAMERULES_STATE_WAIT_FOR_PLAYERS_TO_LOAD: 'pre_game',
};

const n = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const itemKey = (name?: string) => (name && name !== 'empty' ? name.replace(/^item_/, '') : null);

/** Normalize a GSI payload. `heroIdByNpc` resolves the hero when Dota omits the numeric id. */
export function normalizeGsi(p: GsiPayload, heroIdByNpc: Map<string, number>, now = Date.now()): LiveState {
  const items = p.items ?? {};
  const slots = (prefix: string, from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => itemKey(items[`${prefix}${from + i}`]?.name)).filter((x): x is string => !!x);
  const heroName = p.hero?.name ?? '';
  const heroId = n(p.hero?.id, 0) > 0 ? n(p.hero?.id) : (heroIdByNpc.get(heroName) ?? 0);
  const team = p.player?.team_name === 'radiant' || p.player?.team_name === 'dire' ? p.player.team_name : null;

  return {
    receivedAt: now,
    matchId: p.map?.matchid && p.map.matchid !== '0' ? String(p.map.matchid) : null,
    phase: p.map?.game_state ? (PHASES[p.map.game_state] ?? 'unknown') : 'menu',
    clock: typeof p.map?.clock_time === 'number' ? p.map.clock_time : null,
    paused: !!p.map?.paused,
    team,
    hero:
      heroId > 0
        ? {
            id: heroId,
            npcName: heroName,
            level: n(p.hero?.level, 1),
            alive: p.hero?.alive !== false,
            respawnSeconds: n(p.hero?.respawn_seconds),
            healthPercent: n(p.hero?.health_percent, 100),
            manaPercent: n(p.hero?.mana_percent, 100),
            buybackCost: typeof p.hero?.buyback_cost === 'number' ? p.hero.buyback_cost : null,
            buybackCooldown: n(p.hero?.buyback_cooldown),
          }
        : null,
    player: p.player
      ? {
          kills: n(p.player.kills),
          deaths: n(p.player.deaths),
          assists: n(p.player.assists),
          lastHits: n(p.player.last_hits),
          denies: n(p.player.denies),
          gold: n(p.player.gold),
          gpm: n(p.player.gpm),
          xpm: n(p.player.xpm),
        }
      : null,
    items: {
      inventory: slots('slot', 0, 6),
      backpack: slots('slot', 6, 9),
      stash: slots('stash', 0, 6),
      neutral: itemKey(items.neutral0?.name) ?? null,
      teleport: itemKey(items.teleport0?.name) ?? null,
    },
    abilities: Object.entries(p.abilities ?? {})
      .filter(([k, a]) => /^ability\d+$/.test(k) && a?.name && !a.name.startsWith('special_bonus') && !a.name.startsWith('plus_'))
      .map(([, a]) => ({ key: a.name!, level: n(a.level), cooldown: n(a.cooldown), ultimate: !!a.ultimate })),
    spentSkillPoints: spentPoints(p),
  };
}

function spentPoints(p: GsiPayload): number | null {
  const h = p.hero;
  if (!h || typeof h.attributes_level !== 'number' || !p.abilities) return null;
  const talents = [h.talent_1, h.talent_2, h.talent_3, h.talent_4, h.talent_5, h.talent_6, h.talent_7, h.talent_8].filter(Boolean).length;
  const abilities = Object.entries(p.abilities)
    .filter(([k, a]) => /^ability\d+$/.test(k) && a?.name && !a.name.startsWith('special_bonus') && !a.name.startsWith('plus_'))
    .reduce((sum, [, a]) => sum + n(a.level), 0);
  return abilities + talents + h.attributes_level;
}

/** Items the player owns (inventory, backpack, stash), for "what's next" in the overlay. */
export function ownedItems(s: LiveState): Set<string> {
  return new Set([...s.items.inventory, ...s.items.backpack, ...s.items.stash]);
}

/** Find Dota 2 installs from Steam's libraryfolders.vdf (app 570). */
export function dotaPathsFromLibraryFolders(vdfText: string, joinPath: (...p: string[]) => string): string[] {
  const root = kvObj(kvGet(parseKV(vdfText), 'libraryfolders')) ?? {};
  const out: string[] = [];
  for (const v of Object.values(root)) {
    const lib = kvObj(v);
    const path = kvStr(kvGet(lib, 'path'));
    const apps = kvObj(kvGet(lib, 'apps'));
    if (path && apps && '570' in apps) out.push(joinPath(path.replace(/\\\\/g, '\\'), 'steamapps', 'common', 'dota 2 beta'));
  }
  return out;
}

/** Position of a value among benchmark percentiles (0..1). */
export function percentileOf(value: number, table: Array<{ percentile: number; value: number }>): number | null {
  if (!table.length) return null;
  const sorted = [...table].sort((a, b) => a.percentile - b.percentile);
  if (value <= sorted[0].value) return sorted[0].percentile * (value / Math.max(sorted[0].value, 1e-9));
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1];
    const b = sorted[i];
    if (value <= b.value) return a.percentile + ((value - a.value) / Math.max(b.value - a.value, 1e-9)) * (b.percentile - a.percentile);
  }
  return sorted[sorted.length - 1].percentile;
}
