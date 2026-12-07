import { keepPreviousData, QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChannelInput, CosmeticSearch, SaveSetInput, ViewerPreset } from '@core/contracts/api';
import type { RankBracket } from '@core/draft-engine/types';
import type { SettingsPatch } from '@core/contracts/settings';
import { invoke } from './api';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: 1 } },
});

export const qk = {
  appInfo: ['app.info'] as const,
  heroes: ['heroes'] as const,
  hero: (id: number) => ['hero', id] as const,
  items: ['items'] as const,
  cosmetics: (f: CosmeticSearch) => ['cosmetics', f] as const,
  cosmetic: (id: number) => ['cosmetic', id] as const,
  heroCosmetics: (id: number) => ['heroCosmetics', id] as const,
  slotNames: ['slotNames'] as const,
  recent: ['recent'] as const,
  sets: (heroId?: number | null) => ['sets', heroId ?? 'all'] as const,
  set: (id: number) => ['set', id] as const,
  inventory: ['inventory'] as const,
  collection: ['collection'] as const,
  settings: ['settings'] as const,
};

export const useAppInfo = () => useQuery({ queryKey: qk.appInfo, queryFn: () => invoke('app.info') });
export const useHeroes = () => useQuery({ queryKey: qk.heroes, queryFn: () => invoke('heroes.list'), staleTime: Infinity });
export const useHero = (id: number | null) =>
  useQuery({ queryKey: qk.hero(id ?? 0), queryFn: () => invoke('heroes.get', id!), enabled: !!id });
export const useGameItems = () => useQuery({ queryKey: qk.items, queryFn: () => invoke('items.list'), staleTime: Infinity });
export const useCosmeticSearch = (f: CosmeticSearch) =>
  useQuery({ queryKey: qk.cosmetics(f), queryFn: () => invoke('cosmetics.search', f), placeholderData: keepPreviousData });
export const useCosmetic = (id: number | null) =>
  useQuery({ queryKey: qk.cosmetic(id ?? 0), queryFn: () => invoke('cosmetics.get', id!), enabled: !!id });
export const useHeroCosmetics = (heroId: number | null) =>
  useQuery({ queryKey: qk.heroCosmetics(heroId ?? 0), queryFn: () => invoke('cosmetics.forHero', heroId!), enabled: !!heroId });
export const useSlotNames = () =>
  useQuery({ queryKey: qk.slotNames, queryFn: () => invoke('cosmetics.heroSlotNames'), staleTime: Infinity });
export const useRecent = () => useQuery({ queryKey: qk.recent, queryFn: () => invoke('cosmetics.recent') });
export const useSets = (heroId?: number | null) =>
  useQuery({ queryKey: qk.sets(heroId), queryFn: () => invoke('sets.list', { heroId: heroId ?? null }) });
export const useInventoryStatus = () => useQuery({ queryKey: qk.inventory, queryFn: () => invoke('inventory.status') });
export const useCollection = () => useQuery({ queryKey: qk.collection, queryFn: () => invoke('collection.summary') });
export const useSettings = () => useQuery({ queryKey: qk.settings, queryFn: () => invoke('settings.get') });

/** Invalidate everything that depends on ownership / favorites. */
function invalidateCosmetics(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['cosmetics'] });
  void qc.invalidateQueries({ queryKey: ['cosmetic'] });
  void qc.invalidateQueries({ queryKey: ['heroCosmetics'] });
  void qc.invalidateQueries({ queryKey: qk.recent });
  void qc.invalidateQueries({ queryKey: qk.collection });
}

export function useToggleFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => invoke('cosmetics.toggleFavorite', id),
    onSuccess: () => invalidateCosmetics(qc),
  });
}

export function useSaveSet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveSetInput) => invoke('sets.save', input),
    onSuccess: (res) => {
      if (res.ok) {
        void qc.invalidateQueries({ queryKey: ['sets'] });
        void qc.invalidateQueries({ queryKey: qk.collection });
      }
    },
  });
}

export function useSetActions() {
  const qc = useQueryClient();
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['sets'] });
    void qc.invalidateQueries({ queryKey: qk.collection });
  };
  return {
    duplicate: useMutation({ mutationFn: (id: number) => invoke('sets.duplicate', id), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: number) => invoke('sets.delete', id), onSuccess: done }),
    favorite: useMutation({ mutationFn: (id: number) => invoke('sets.toggleFavorite', id), onSuccess: done }),
  };
}

export function useInventorySync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (steamInput: string) => invoke('inventory.sync', steamInput),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.inventory });
      void qc.invalidateQueries({ queryKey: qk.settings });
      invalidateCosmetics(qc);
    },
  });
}

export function useInventoryClear() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => invoke('inventory.clear'),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.inventory });
      invalidateCosmetics(qc);
    },
  });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: SettingsPatch) => invoke('settings.set', patch),
    onSuccess: (s) => qc.setQueryData(qk.settings, s),
  });
}

export function useDataUpdate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => invoke('data.update'),
    onSuccess: (res) => {
      if (res.updated) void qc.invalidateQueries();
      else void qc.invalidateQueries({ queryKey: qk.appInfo });
    },
  });
}

/** Display language for cosmetic names (user setting). */
export function useNameLang(): 'en' | 'ru' {
  return useSettings().data?.cosmeticNameLanguage ?? 'en';
}

/* ───────── 3D viewer ───────── */

export const useModelStatus = () => useQuery({ queryKey: ['models.status'], queryFn: () => invoke('models.status') });

export const useResolvedModels = (heroId: number | null, assignments: Record<string, number>) =>
  useQuery({
    queryKey: ['models.resolve', heroId, assignments],
    queryFn: () => invoke('models.resolve', { heroId: heroId!, assignments }),
    enabled: !!heroId,
    placeholderData: keepPreviousData,
  });

export const useViewerPreset = () => useQuery({ queryKey: ['viewer.preset'], queryFn: () => invoke('viewer.getPreset') });

export function useSaveViewerPreset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: ViewerPreset) => invoke('viewer.savePreset', p),
    onSuccess: (p) => qc.setQueryData(['viewer.preset'], p),
  });
}

export function useModelImport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (folder?: string) => invoke('models.importFolder', folder),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['models.status'] });
      void qc.invalidateQueries({ queryKey: ['models.resolve'] });
      void qc.invalidateQueries({ queryKey: qk.settings });
    },
  });
}

export function useModelClear() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => invoke('models.clear'),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['models.status'] });
      void qc.invalidateQueries({ queryKey: ['models.resolve'] });
    },
  });
}

/* ───────── Draft analyzer ───────── */

export const useDraftStatus = (bracket: RankBracket) =>
  useQuery({ queryKey: ['draft.status', bracket], queryFn: () => invoke('draft.status', bracket) });

export function useDraftSync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (bracket: RankBracket) => invoke('draft.sync', bracket),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['draft.status'] });
      void qc.invalidateQueries({ queryKey: ['draft.analyze'] });
    },
  });
}

export const useDraftAnalysis = (input: ChannelInput<'draft.analyze'>, enabled: boolean) =>
  useQuery({
    queryKey: ['draft.analyze', input],
    queryFn: () => invoke('draft.analyze', input),
    enabled,
    placeholderData: keepPreviousData,
  });

/* ───────── Build assistant ───────── */

export const useBuild = (input: ChannelInput<'builds.recommend'> | null) =>
  useQuery({
    queryKey: ['builds.recommend', input],
    queryFn: () => invoke('builds.recommend', input!),
    enabled: !!input,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });

/* ───────── Match history & analytics ───────── */

const MATCH_KEYS = [['matches.status'], ['matches.list'], ['matches.get'], ['analytics.summary'], ['analytics.coach'], ['analytics.compare']];
export function invalidateMatches(qc: ReturnType<typeof useQueryClient>) {
  for (const k of MATCH_KEYS) void qc.invalidateQueries({ queryKey: k });
  void qc.invalidateQueries({ queryKey: qk.settings });
}

export const useMatchesStatus = () => useQuery({ queryKey: ['matches.status'], queryFn: () => invoke('matches.status') });

export function useMatchesSync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (steamId?: string) => invoke('matches.sync', steamId),
    onSettled: () => invalidateMatches(qc),
  });
}

export const useMatchList = (input: ChannelInput<'matches.list'>) =>
  useQuery({ queryKey: ['matches.list', input], queryFn: () => invoke('matches.list', input), placeholderData: keepPreviousData });

export const useMatchView = (matchId: number) => useQuery({ queryKey: ['matches.get', matchId], queryFn: () => invoke('matches.get', matchId) });

export const useAnalyticsSummary = (input: ChannelInput<'analytics.summary'>) =>
  useQuery({ queryKey: ['analytics.summary', input], queryFn: () => invoke('analytics.summary', input), placeholderData: keepPreviousData });

export const useCoachReport = () => useQuery({ queryKey: ['analytics.coach'], queryFn: () => invoke('analytics.coach') });

export const useCompare = (a: number | null, b: number | null) =>
  useQuery({ queryKey: ['analytics.compare', a, b], queryFn: () => invoke('analytics.compare', { a: a!, b: b! }), enabled: !!a && !!b && a !== b });
