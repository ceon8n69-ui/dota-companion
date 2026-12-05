/**
 * Game bridge (stage 7): Dota 2 Game State Integration (GSI).
 * Valve sends JSON over HTTP to a local endpoint configured by a cfg file in
 * `game/dota/cfg/gamestate_integration/`. Only data Valve exposes to players is used;
 * the client and its files are never modified.
 */
export interface GsiPayload {
  provider?: { name: string; appid: number; version: number; timestamp: number };
  map?: { matchid?: string; game_time?: number; clock_time?: number; game_state?: string; daytime?: boolean };
  player?: { steamid?: string; kills?: number; deaths?: number; assists?: number; gold?: number; gpm?: number; xpm?: number };
  hero?: { id?: number; name?: string; level?: number; alive?: boolean; health?: number; max_health?: number; mana?: number; max_mana?: number };
  items?: Record<string, { name: string; charges?: number; cooldown?: number }>;
  draft?: Record<string, unknown>;
}

export interface GameBridge {
  start(port: number, authToken: string): Promise<void>;
  stop(): Promise<void>;
  onState(cb: (state: GsiPayload) => void): () => void;
  isGameRunning(): boolean;
}
