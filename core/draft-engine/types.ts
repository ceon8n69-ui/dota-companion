/**
 * Draft engine (stage 5): counters, synergy, positions, team strength.
 * Every recommendation carries an explanation and the statistics it rests on
 * (patch, rank bracket, sample size) so low-confidence numbers are visible.
 */
export type Position = 1 | 2 | 3 | 4 | 5;

export interface DraftState {
  patch: string;
  rankBracket: string | null;
  radiant: number[]; // hero ids
  dire: number[];
  bans: number[];
  mySide: 'radiant' | 'dire' | null;
}

export interface Evidence {
  metric: 'matchup_winrate' | 'synergy_winrate' | 'position_share';
  value: number;
  sampleSize: number;
  patch: string;
  source: string;
}

export interface HeroSuggestion {
  heroId: number;
  score: number;
  position: Position | null;
  reasons: Array<{ text: string; evidence: Evidence[] }>;
  confidence: 'high' | 'medium' | 'low';
}

export interface DraftAnalysis {
  winProbability: number | null;
  threats: Array<{ heroId: number; reason: string }>;
  suggestions: HeroSuggestion[];
}

export interface DraftEngine {
  analyze(state: DraftState): Promise<DraftAnalysis>;
}
