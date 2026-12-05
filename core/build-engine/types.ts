/**
 * Build engine (stage 6): situational item builds, skill order and talents.
 * Each recommendation explains why it fits the current match.
 */
export interface BuildContext {
  heroId: number;
  patch: string;
  position: number | null;
  allies: number[];
  enemies: number[];
}

export interface ItemRecommendation {
  itemKey: string;
  phase: 'start' | 'early' | 'core' | 'situational' | 'late';
  priority: number;
  category: 'offense' | 'defense' | 'utility';
  reason: string;
  alternatives: string[];
}

export interface BuildRecommendation {
  items: ItemRecommendation[];
  skillOrder: string[];
  talents: Array<{ level: number; abilityKey: string; reason: string }>;
  basedOn: { patch: string; matches: number; source: string };
}

export interface BuildEngine {
  recommend(ctx: BuildContext): Promise<BuildRecommendation>;
}
