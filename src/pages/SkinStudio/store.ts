import { create } from 'zustand';
import type { CosmeticSearch } from '@core/contracts/api';

export type CatalogFilters = Required<
  Pick<CosmeticSearch, 'sort'>
> & {
  heroId: number | null;
  slot: string | null;
  rarities: string[];
  types: string[];
  query: string;
  favoritesOnly: boolean;
  ownership: 'owned' | 'not_owned' | 'unavailable' | 'unknown' | null;
  includeDefaults: boolean;
};

export const DEFAULT_FILTERS: CatalogFilters = {
  heroId: null,
  slot: null,
  rarities: [],
  types: [],
  query: '',
  sort: 'newest',
  favoritesOnly: false,
  ownership: null,
  includeDefaults: false,
};

interface StudioState {
  filters: CatalogFilters;
  setFilters: (patch: Partial<CatalogFilters>) => void;
  resetFilters: () => void;
}

/** Catalog filters survive tab switches inside Skin Studio. */
export const useStudioStore = create<StudioState>((set) => ({
  filters: DEFAULT_FILTERS,
  setFilters: (patch) => set((s) => ({ filters: { ...s.filters, ...patch } })),
  resetFilters: () => set({ filters: DEFAULT_FILTERS }),
}));
