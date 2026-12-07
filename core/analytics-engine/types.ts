/**
 * Analytics engine and AI Coach (stage 8). Reports are built only from matches that were
 * actually imported from OpenDota; missing data is reported as missing, never estimated.
 */

/** One of the user's matches as stored locally (OpenDota player_caches row, normalized). */
export interface PlayerMatch {
  accountId: number;
  matchId: number;
  playerSlot: number;
  isRadiant: boolean;
  /** null when the match result is unknown (OpenDota returns radiant_win = null). */
  won: boolean | null;
  heroId: number;
  startTime: number;
  duration: number;
  gameMode: number | null;
  lobbyType: number | null;
  kills: number;
  deaths: number;
  assists: number;
  gpm: number | null;
  xpm: number | null;
  lastHits: number | null;
  denies: number | null;
  heroDamage: number | null;
  towerDamage: number | null;
  heroHealing: number | null;
  level: number | null;
  /** 1 safe lane, 2 mid, 3 off lane, 4 jungle (OpenDota lane_role, parsed matches only). */
  laneRole: number | null;
  isRoaming: boolean | null;
  partySize: number | null;
  averageRank: number | null;
  leaverStatus: number | null;
  /** Final inventory item ids (item_0..item_5, empty slots removed). */
  items: number[];
  neutralItem: number | null;
  /** Item key → number of purchases (parsed matches only). */
  purchase: Record<string, number> | null;
  /** Item key → sum of purchase times in seconds (parsed matches only). */
  purchaseTime: Record<string, number> | null;
  allies: number[];
  enemies: number[];
  /** Position 1–5 estimated by OpenDota from a fully parsed match (set after details import). */
  position: number | null;
  hasDetails: boolean;
}

export interface BenchmarkValue {
  raw: number | null;
  pct: number | null;
}

export interface DetailPlayer {
  slot: number;
  accountId: number | null;
  name: string | null;
  heroId: number;
  isRadiant: boolean;
  kills: number;
  deaths: number;
  assists: number;
  gpm: number | null;
  xpm: number | null;
  lastHits: number | null;
  denies: number | null;
  heroDamage: number | null;
  towerDamage: number | null;
  heroHealing: number | null;
  netWorth: number | null;
  level: number | null;
  items: number[];
  backpack: number[];
  neutralItem: number | null;
  laneRole: number | null;
  position: number | null;
  rankTier: number | null;
  purchaseLog: Array<{ time: number; key: string }> | null;
  abilityUpgrades: number[] | null;
  benchmarks: Record<string, BenchmarkValue> | null;
}

export interface MatchDetail {
  matchId: number;
  /** true when OpenDota has parsed the replay (purchase logs, lanes, timelines). */
  parsed: boolean;
  patch: number | null;
  radiantWin: boolean | null;
  duration: number;
  startTime: number;
  gameMode: number | null;
  lobbyType: number | null;
  radiantScore: number | null;
  direScore: number | null;
  radiantGoldAdv: number[] | null;
  players: DetailPlayer[];
}

export interface ItemRef {
  id: number;
  key: string;
  name: string;
  cost: number | null;
}

export interface StatsFilter {
  heroId?: number | null;
  laneRole?: number | null;
  /** Only matches from the last N days. */
  days?: number | null;
  rankedOnly?: boolean;
}

export interface Aggregate {
  matches: number;
  wins: number;
  winrate: number | null;
  kda: number | null;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  gpm: number | null;
  xpm: number | null;
  lastHitsPerMin: number | null;
  heroDamagePerMin: number | null;
  durationMin: number | null;
  /** How many matches carried each optional metric (gpm etc. may be missing in old matches). */
  withEconomy: number;
}

export interface GroupStat extends Aggregate {
  key: number;
}

export interface MatchupStat {
  heroId: number;
  matches: number;
  wins: number;
  winrate: number;
  /** Win rate shrunk towards the player's overall win rate (k = 10 matches). */
  adjusted: number;
  delta: number;
}

export interface ItemEffect {
  itemId: number;
  key: string;
  name: string;
  matches: number;
  winrate: number;
  /** Win rate in the same hero's matches that ended without this item. */
  winrateWithout: number | null;
  /** Average first purchase minute from parsed matches; null when no parsed match has it. */
  avgMinute: number | null;
  timedMatches: number;
}

export interface BuildPattern {
  heroId: number;
  items: number[];
  matches: number;
  wins: number;
  winrate: number;
  lastPlayed: number;
}

export interface TrendPoint {
  from: number;
  to: number;
  matches: number;
  winrate: number;
  gpm: number | null;
  kda: number | null;
}

export interface AnalyticsSummary {
  filter: StatsFilter;
  total: Aggregate;
  recent: Aggregate;
  byHero: GroupStat[];
  byLane: GroupStat[];
  byPosition: GroupStat[];
  byDuration: Array<GroupStat & { label: string }>;
  byParty: Array<GroupStat & { label: string }>;
  trend: TrendPoint[];
  vsEnemies: { best: MatchupStat[]; worst: MatchupStat[] };
  withAllies: { best: MatchupStat[]; worst: MatchupStat[] };
  items: ItemEffect[];
  builds: BuildPattern[];
  firstMatchAt: number | null;
  lastMatchAt: number | null;
}

export interface CompareRow {
  key: string;
  label: string;
  a: number | null;
  b: number | null;
  diff: number | null;
  higherIsBetter: boolean;
}

export type FindingKind = 'strength' | 'weakness' | 'info';

export interface CoachFinding {
  id: string;
  kind: FindingKind;
  title: string;
  detail: string;
  /** Concrete numbers the finding is based on. */
  evidence: string[];
  /** Matches illustrating the finding (most recent first). */
  matchIds: number[];
  sample: number;
}

export interface CoachReport {
  generatedAt: number;
  matchesAnalyzed: number;
  detailedMatches: number;
  enough: boolean;
  findings: CoachFinding[];
  recommendations: string[];
  limits: string[];
}
