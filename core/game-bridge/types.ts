/**
 * Game bridge (stage 7): Dota 2 Game State Integration (GSI).
 * Valve's client POSTs JSON to a local endpoint listed in a cfg file under
 * `game/dota/cfg/gamestate_integration/` when Dota runs with `-gamestateintegration`.
 * Only data Valve exposes to the player is used; the client and its files are not modified.
 */

/** Raw payload as sent by Dota (fields we use; everything is optional). */
export interface GsiPayload {
  provider?: { name?: string; appid?: number; version?: number; timestamp?: number };
  map?: {
    matchid?: string;
    game_time?: number;
    clock_time?: number;
    daytime?: boolean;
    game_state?: string;
    paused?: boolean;
    win_team?: string;
    radiant_score?: number;
    dire_score?: number;
  };
  player?: {
    steamid?: string;
    accountid?: string;
    name?: string;
    team_name?: string;
    kills?: number;
    deaths?: number;
    assists?: number;
    last_hits?: number;
    denies?: number;
    gold?: number;
    gold_reliable?: number;
    gold_unreliable?: number;
    gpm?: number;
    xpm?: number;
    net_worth?: number;
  };
  hero?: {
    id?: number;
    name?: string;
    level?: number;
    alive?: boolean;
    respawn_seconds?: number;
    buyback_cost?: number;
    buyback_cooldown?: number;
    health_percent?: number;
    mana_percent?: number;
    aghanims_scepter?: boolean;
    aghanims_shard?: boolean;
    attributes_level?: number;
    talent_1?: boolean;
    talent_2?: boolean;
    talent_3?: boolean;
    talent_4?: boolean;
    talent_5?: boolean;
    talent_6?: boolean;
    talent_7?: boolean;
    talent_8?: boolean;
  };
  abilities?: Record<string, { name?: string; level?: number; cooldown?: number; ultimate?: boolean; can_cast?: boolean; passive?: boolean }>;
  items?: Record<string, { name?: string; charges?: number; cooldown?: number }>;
  auth?: { token?: string };
  previously?: unknown;
  added?: unknown;
}

export type GamePhase = 'menu' | 'hero_selection' | 'strategy' | 'pre_game' | 'in_progress' | 'post_game' | 'unknown';

export interface LiveState {
  receivedAt: number; // ms
  matchId: string | null;
  phase: GamePhase;
  clock: number | null; // seconds, can be negative before the horn
  paused: boolean;
  team: 'radiant' | 'dire' | null;
  hero: {
    id: number;
    npcName: string;
    level: number;
    alive: boolean;
    respawnSeconds: number;
    healthPercent: number;
    manaPercent: number;
    buybackCost: number | null;
    buybackCooldown: number;
  } | null;
  player: {
    kills: number;
    deaths: number;
    assists: number;
    lastHits: number;
    denies: number;
    gold: number;
    gpm: number;
    xpm: number;
  } | null;
  items: { inventory: string[]; backpack: string[]; stash: string[]; neutral: string | null; teleport: string | null };
  abilities: Array<{ key: string; level: number; cooldown: number; ultimate: boolean }>;
  /** Ability points spent (abilities + talents + attribute bonus); null when the game did not send talents/attributes. */
  spentSkillPoints: number | null;
}

export interface GameBridge {
  start(port: number, authToken: string): Promise<void>;
  stop(): Promise<void>;
  onState(cb: (state: LiveState) => void): () => void;
  isGameRunning(): boolean;
}
