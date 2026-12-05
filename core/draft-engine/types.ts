/**
 * Draft engine (stage 5): counters, synergy, positions, team strength.
 * Every recommendation carries an explanation and the statistics it rests on
 * (patch, rank bracket, sample size) so low-confidence numbers are visible.
 */
export type Position = 1 | 2 | 3 | 4 | 5;
export const POSITIONS: Position[] = [1, 2, 3, 4, 5];

export const RANK_BRACKETS = [
  { id: 'herald_guardian', label: 'Рекрут – Страж', min: 10, max: 29 },
  { id: 'crusader_archon', label: 'Рыцарь – Герой', min: 30, max: 49 },
  { id: 'legend_ancient', label: 'Легенда – Властелин', min: 50, max: 69 },
  { id: 'divine_immortal', label: 'Божество – Титан', min: 70, max: 89 },
  { id: 'all', label: 'Все ранги', min: 10, max: 89 },
] as const;
export type RankBracket = (typeof RANK_BRACKETS)[number]['id'];

export type Confidence = 'high' | 'medium' | 'low';

export interface WinCount {
  games: number;
  wins: number;
}

/** Aggregated statistics for one patch + rank bracket. */
export interface DraftStats {
  patch: string;
  bracket: RankBracket;
  matches: number;
  days: number;
  heroes: Map<number, WinCount>;
  /** key `${a}:${b}` — games where a played against b, wins = a's wins */
  matchups: Map<string, WinCount>;
  /** key `${min}:${max}` — games where both were on the same team, wins = that team's wins */
  synergy: Map<string, WinCount>;
  /** hero -> games per position (index 1..5), from parsed pro matches */
  positions: Map<number, number[]>;
}

export interface HeroMeta {
  id: number;
  name: string;
  roles: string[];
}

export interface DraftState {
  radiant: number[]; // hero ids, up to 5
  dire: number[];
  bans: number[];
  mySide: 'radiant' | 'dire';
  myPosition: Position | null;
  /** The hero the user plays (must be on mySide), for the threats list */
  myHeroId: number | null;
}

export interface Evidence {
  kind: 'matchup' | 'synergy' | 'hero' | 'position';
  text: string;
  /** contribution to the score in percentage points of win probability (approx.) */
  impact: number;
  games: number;
  confidence: Confidence;
}

export interface HeroSuggestion {
  heroId: number;
  score: number; // estimated win probability of my team with this hero, 0..1
  delta: number; // vs. average pick, percentage points
  position: Position | null;
  positionFit: number; // 0..1 share of this hero's games at that position
  reasons: Evidence[];
  confidence: Confidence;
}

export interface TeamAnalysis {
  side: 'radiant' | 'dire';
  heroes: number[];
  positions: Array<{ heroId: number; position: Position; share: number }>;
  strengths: Evidence[];
  weaknesses: Evidence[];
}

export interface DraftAnalysis {
  patch: string;
  bracket: RankBracket;
  sample: { matches: number; days: number };
  radiantWinProbability: number | null;
  teams: [TeamAnalysis, TeamAnalysis];
  threats: Array<{ heroId: number; impact: number; text: string; games: number; confidence: Confidence }>;
  suggestions: HeroSuggestion[];
  notes: string[];
}

export interface DraftEngine {
  analyze(state: DraftState): Promise<DraftAnalysis>;
}
