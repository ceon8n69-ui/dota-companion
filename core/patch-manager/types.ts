import type * as s from '../../database/schema';

type Rec<T extends { $inferInsert: unknown }> = Omit<T['$inferInsert'], 'dataVersion'>;

export type HeroRecord = Rec<typeof s.heroes> & { id: number };
export type ItemRecord = Rec<typeof s.items> & { id: number };
export type AbilityRecord = Rec<typeof s.abilities>;
export type HeroAbilityRecord = typeof s.heroAbilities.$inferInsert;
export type PatchRecord = Rec<typeof s.patches>;
export type CosmeticRecord = Rec<typeof s.cosmeticItems> & { id: number };
export type SlotRecord = Rec<typeof s.cosmeticSlots>;
export type CompatRecord = Omit<Rec<typeof s.cosmeticCompatibility>, 'id'>;
export type OfficialSetRecord = Rec<typeof s.cosmeticOfficialSets>;

export interface SourceStamp {
  id: string;
  url: string;
  contentHash: string;
}

/** Normalized game dataset. Produced from upstream sources, stored as the offline seed, ingested into SQLite. */
export interface DataBundle {
  formatVersion: 1;
  version: string;
  patch: string | null;
  generatedAt: string;
  sources: SourceStamp[];
  patches: PatchRecord[];
  heroes: HeroRecord[];
  items: ItemRecord[];
  abilities: AbilityRecord[];
  heroAbilities: HeroAbilityRecord[];
  cosmetics: CosmeticRecord[];
  slots: SlotRecord[];
  compatibility: CompatRecord[];
  officialSets: OfficialSetRecord[];
}

/** Abstract HTTP fetcher so core code stays independent from Electron/Node specifics. */
export type TextFetcher = (url: string) => Promise<string>;
