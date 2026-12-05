/**
 * Analytics engine and AI Coach (stage 8). Reports are built only from matches that were
 * actually recorded or imported; missing data is reported as missing, never estimated.
 */
export interface MatchSummary {
  matchId: string;
  startedAt: number;
  durationSec: number;
  heroId: number;
  position: number | null;
  won: boolean;
  kills: number;
  deaths: number;
  assists: number;
  gpm: number;
  xpm: number;
  items: string[];
}

export interface PlayerStats {
  matches: number;
  winrate: number;
  kda: number;
  gpm: number;
  xpm: number;
  byHero: Array<{ heroId: number; matches: number; winrate: number }>;
  byPosition: Array<{ position: number; matches: number; winrate: number }>;
}

export interface CoachReport {
  generatedAt: number;
  basedOnMatches: string[];
  findings: Array<{ title: string; detail: string; evidence: string[] }>;
  recommendations: string[];
}
