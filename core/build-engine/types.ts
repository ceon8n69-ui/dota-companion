/**
 * Build engine (stage 6): situational item builds, skill order and talents.
 * Each recommendation explains why it fits the current match and on what data it rests.
 */
export type Confidence = 'high' | 'medium' | 'low';

/** One parsed pro game of the hero (OpenDota player_matches). */
export interface ProGame {
  win: boolean;
  skills: number[] | null; // ability ids in level-up order
  purchases: Array<{ key: string; time: number }> | null;
}

/** Public parsed-match item timing buckets (OpenDota scenarios/itemTimings). */
export interface TimingRow {
  item: string;
  time: number; // bucket upper bound, seconds
  games: number;
  wins: number;
}

export interface ItemInfo {
  key: string;
  name: string;
  cost: number | null;
  components: string[] | null;
  isNeutral: boolean;
}

export interface AbilityInfo {
  key: string;
  name: string;
  description: string | null;
  behavior: string | string[] | null;
  damageType: string | null;
}

export interface HeroInfo {
  id: number;
  name: string;
  roles: string[];
  attackType: string; // 'Melee' | 'Ranged'
  primaryAttr: string;
  abilities: AbilityInfo[]; // regular abilities only
}

export interface TalentInfo {
  key: string;
  name: string;
  tier: 1 | 2 | 3 | 4; // levels 10 / 15 / 20 / 25
}

export type Phase = 'start' | 'early' | 'core' | 'late';

export interface ItemPick {
  key: string;
  name: string;
  phase: Phase;
  share: number; // share of pro games where bought
  games: number;
  medianTime: number | null; // seconds
  winrate: number | null; // pro games where bought
  publicWinrate: number | null; // public games, all timings
  publicGames: number;
  quantity?: number; // average count for starting items
  alternatives: string[];
  reason: string;
}

export interface SituationalItem {
  key: string;
  name: string;
  category: 'defense' | 'offense' | 'utility';
  score: number;
  reasons: string[];
  triggeredBy: number[]; // enemy hero ids
  popularShare: number | null; // share of pro games of this hero where bought
  confidence: Confidence;
}

export interface SkillStep {
  level: number;
  abilityKey: string;
  name: string;
  share: number;
  games: number;
}

export interface TalentTier {
  heroLevel: 10 | 15 | 20 | 25;
  options: Array<{ key: string; name: string; share: number; games: number; winrate: number | null }>;
  recommended: string | null;
}

export interface BuildRecommendation {
  heroId: number;
  role: 'core' | 'support';
  sample: { proGames: number; proWinrate: number | null; publicGames: number; patchNote: string };
  starting: ItemPick[];
  early: ItemPick[];
  core: ItemPick[];
  late: ItemPick[];
  situational: SituationalItem[];
  priority: Array<{ key: string; name: string; phase: Phase | 'situational'; why: string }>;
  skills: SkillStep[];
  talents: TalentTier[];
  notes: string[];
}
