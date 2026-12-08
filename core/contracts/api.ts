/**
 * Typed IPC contract between renderer and main process.
 * Channel name -> [input zod schema, output type]. Main validates every input with zod.
 */
import { z } from 'zod';
import type { CompatRule, LoadoutIssue, LoadoutSlot } from '../cosmetics-engine/loadout';
import { settingsPatchSchema, type AppSettings } from './settings';
import type { DraftAnalysis, RankBracket } from '../draft-engine/types';
import type { SyncProgress, SyncResult } from '../draft-engine/sync';
import type { BuildRecommendation } from '../build-engine/types';
import type { LiveState } from '../game-bridge/types';
import type { AnalyticsSummary, CoachReport, CompareRow, MatchDetail, PlayerMatch } from '../analytics-engine/types';
import type { MatchSyncProgress, MatchSyncResult } from '../analytics-engine/sync';
import type { CoachTip } from '../live-coach/engine';

/* ───────── Icons from the installed game ───────── */

export interface GameIconsStatus {
  dotaPath: string | null;
  available: boolean;
  error: string | null;
  coverage: Array<{ kind: 'hero' | 'item' | 'ability' | 'econ'; label: string; total: number; found: number; missing: string[] }>;
}

/* ───────── Match history & analytics (stage 8) ───────── */

export interface MatchesStatus {
  accountId: number | null;
  /** Why the account is not usable yet (no SteamID, custom URL not resolved…). */
  problem: string | null;
  profile: { name: string | null; avatar: string | null; rankTier: number | null; lastSyncAt: number | null } | null;
  total: number;
  detailed: number;
  syncing: boolean;
}

export interface MatchView {
  match: PlayerMatch;
  detail: MatchDetail | null;
  detailFetchedAt: number | null;
  /** ability id → name for the ability upgrade timeline of every player. */
  abilities: Record<number, { key: string; name: string }>;
}

/* ───────── DTOs ───────── */

export type OwnershipStatus = 'owned' | 'not_owned' | 'unavailable' | 'unknown';

export interface AppInfo {
  appVersion: string;
  isPackaged: boolean;
  userDataPath: string;
  logPath: string;
  dataVersion: string | null;
  patch: string | null;
  dataOrigin: 'seed' | 'online' | null;
  dataImportedAt: number | null;
  stats: Record<string, number> | null;
}

export interface DataUpdateResult {
  updated: boolean;
  version: string;
  previousVersion: string | null;
  stats: Record<string, number>;
}

export interface DataProgress {
  step: string;
  done: number;
  total: number;
}

export interface HeroListItem {
  id: number;
  npcName: string;
  shortName: string;
  localizedName: string;
  primaryAttr: string;
  attackType: string;
  roles: string[];
  cosmeticsCount: number;
}

export interface AbilityDto {
  key: string;
  name: string;
  description: string | null;
  kind: 'ability' | 'talent' | 'facet';
  level: number | null;
  label: string | null;
  damageType: string | null;
  cooldown: string | string[] | null;
  manaCost: string | string[] | null;
  behavior: string | string[] | null;
  imagePath: string | null;
}

export interface HeroDetail extends HeroListItem {
  stats: Record<string, number | null>;
  abilities: AbilityDto[];
  slots: SlotDto[];
  dataVersion: string;
}

export interface GameItemDto {
  id: number;
  key: string;
  name: string;
  cost: number | null;
  description: string | null;
  components: string[] | null;
  attributes: Array<{ key: string; display?: string; value: string }> | null;
  cooldown: number | null;
  manaCost: number | null;
  isNeutral: boolean;
}

export interface SlotDto extends LoadoutSlot {
  heroId: number;
  slotIndex: number;
  labelRu: string | null;
  labelEn: string | null;
}

export interface CosmeticListItem {
  id: number;
  nameEn: string;
  nameRu: string | null;
  heroId: number | null;
  heroName: string | null;
  slot: string | null;
  type: string;
  rarity: string;
  rarityRank: number;
  imageInventory: string | null;
  createdAt: string | null;
  isDefault: boolean;
  isFavorite: boolean;
  officialSetKey: string | null;
  ownership: OwnershipStatus;
}

export interface CosmeticDetail extends CosmeticListItem {
  codeName: string;
  descriptionEn: string | null;
  prefab: string;
  hasModel: boolean;
  changesHeroModel: boolean;
  obtainable: boolean;
  bundleItems: CosmeticListItem[];
  officialSet: { key: string; nameEn: string; items: CosmeticListItem[] } | null;
  rules: CompatRule[];
  sourceId: string;
  dataVersion: string;
}

export interface CosmeticSearchResult {
  items: CosmeticListItem[];
  total: number;
}

export interface OfficialSetDto {
  key: string;
  nameEn: string;
  nameRu: string | null;
  heroId: number | null;
  itemIds: number[];
}

export interface HeroCosmeticsBundle {
  heroId: number;
  slots: SlotDto[];
  rules: CompatRule[];
  items: CosmeticListItem[]; // every equippable item for the hero (incl. defaults)
  officialSets: OfficialSetDto[];
}

export interface CustomSetDto {
  id: number;
  heroId: number;
  heroName: string;
  name: string;
  isFavorite: boolean;
  createdAt: number;
  updatedAt: number;
  assignments: Record<string, number>;
}

export interface SaveSetResult {
  ok: boolean;
  set: CustomSetDto | null;
  issues: LoadoutIssue[];
}

export interface InventoryStatus {
  steamId: string | null;
  lastSyncAt: number | null;
  totalAssets: number;
  matchedItems: number;
}

export interface InventorySyncResult extends InventoryStatus {
  unmatchedNames: string[];
}

export interface CollectionSummary {
  total: number;
  owned: number;
  notOwned: number;
  unavailable: number;
  unknown: number;
  favorites: number;
  customSets: number;
  inventorySynced: boolean;
}

export interface ModelLibraryStatus {
  libraryPath: string | null;
  models: number;
  heroesTotal: number;
  heroesWithModel: number;
  itemsWithModel: number;
}

export interface ModelImportResult extends ModelLibraryStatus {
  scannedFiles: number;
  matchedFiles: number;
}

export interface ResolvedPart {
  slotName: string;
  itemId: number;
  itemName: string;
  isDefault: boolean;
  modelKey: string;
  assetId: number | null;
  url: string | null;
}

export interface ResolvedLoadoutModels {
  heroId: number;
  base: {
    modelKey: string | null;
    assetId: number | null;
    url: string | null;
    replacedByItemId: number | null;
    /** Replacement model (arcana/persona) that is not in the library; the standard model is shown instead. */
    missingReplacement: string | null;
  };
  parts: ResolvedPart[];
}

export const LIGHTING_PRESETS = ['studio', 'sunset', 'night', 'neutral'] as const;
export const BACKGROUND_SCENES = ['arena', 'radiant', 'dire', 'plain'] as const;
export interface ViewerPreset {
  lighting: (typeof LIGHTING_PRESETS)[number];
  background: (typeof BACKGROUND_SCENES)[number];
  autoRotate: boolean;
}

export interface DraftStatus {
  patch: string | null;
  patchStart: number | null;
  bracket: RankBracket;
  days: number;
  expectedDays: number;
  matches: number;
  lastFetchedAt: number | null;
  syncing: boolean;
}

export interface BuildResultDto extends BuildRecommendation {
  dataFetchedAt: number | null;
  offline: boolean;
}

export interface DraftContext {
  enemies: number[];
  allies: number[];
  mySide: 'radiant' | 'dire';
  myHeroId: number | null;
  myPosition: 1 | 2 | 3 | 4 | 5 | null;
}

export interface LiveStatus {
  port: number;
  serverError: string | null;
  connected: boolean;
  lastPacketAt: number | null;
  gameRunning: boolean;
  dotaPath: string | null;
  configInstalled: boolean;
  /** Every detected Dota install and whether our config there matches the current port and key. */
  installs: Array<{ path: string; config: 'ok' | 'outdated' | 'missing' }>;
  launchOption: string;
  packetsAccepted: number;
  /** Packets that came with another key: an old config file from a previous install. */
  packetsRejected: number;
  /** Whether the running dota2.exe was started with -gamestateintegration (Windows); null when unknown. */
  launchOptionActive: boolean | null;
  /** When our config was last written (ms); the game reads it only at start-up. */
  configWrittenAt: number | null;
  /** Other integration files in the game's folder: another app's, or a stale copy of ours. */
  otherConfigs: Array<{ dotaPath: string; file: string; uri: string | null; samePort: boolean; sentRejected: boolean }>;
}

export interface Benchmarks {
  heroId: number;
  metrics: Record<string, Array<{ percentile: number; value: number }>>;
}

/* ───────── Input schemas ───────── */

const id = z.number().int().positive();

export const cosmeticSearchSchema = z.object({
  heroId: z.number().int().nullable().optional(),
  slot: z.string().nullable().optional(),
  rarities: z.array(z.string()).optional(),
  types: z.array(z.string()).optional(),
  query: z.string().max(100).optional(),
  sort: z.enum(['newest', 'oldest', 'rarity', 'name']).default('newest'),
  favoritesOnly: z.boolean().optional(),
  ownership: z.enum(['owned', 'not_owned', 'unavailable', 'unknown']).nullable().optional(),
  officialSetKey: z.string().nullable().optional(),
  includeDefaults: z.boolean().optional(),
  limit: z.number().int().min(1).max(500).default(120),
  offset: z.number().int().min(0).default(0),
});
export type CosmeticSearch = z.input<typeof cosmeticSearchSchema>;

export const saveSetSchema = z.object({
  id: id.nullable().optional(),
  heroId: id,
  name: z.string().trim().min(1, 'Введите название').max(80),
  assignments: z.record(z.string(), id),
});
export type SaveSetInput = z.infer<typeof saveSetSchema>;

const bracketSchema = z.enum(['herald_guardian', 'crusader_archon', 'legend_ancient', 'divine_immortal', 'all']);

export const contract = {
  'app.info': z.void(),
  'app.openLogs': z.void(),
  'app.backupDatabase': z.void(),
  'app.checkForUpdates': z.void(),
  'app.openExternal': z.string().url(),
  'data.update': z.void(),
  'heroes.list': z.void(),
  'heroes.get': id,
  'items.list': z.void(),
  'cosmetics.search': cosmeticSearchSchema,
  'cosmetics.get': id,
  'cosmetics.forHero': id,
  'cosmetics.heroSlotNames': z.void(),
  'cosmetics.toggleFavorite': id,
  'cosmetics.markViewed': id,
  'cosmetics.recent': z.void(),
  'sets.list': z.object({ heroId: id.nullable().optional() }).optional(),
  'sets.get': id,
  'sets.save': saveSetSchema,
  'sets.duplicate': id,
  'sets.delete': id,
  'sets.toggleFavorite': id,
  'inventory.status': z.void(),
  'inventory.sync': z.string().trim().min(2).max(200),
  'inventory.clear': z.void(),
  'collection.summary': z.void(),
  'models.status': z.void(),
  'models.importFolder': z.string().min(1).max(1000).optional(),
  'models.clear': z.void(),
  'models.resolve': z.object({ heroId: id, assignments: z.record(z.string(), id) }),
  'viewer.getPreset': z.void(),
  'viewer.savePreset': z.object({
    lighting: z.enum(LIGHTING_PRESETS),
    background: z.enum(BACKGROUND_SCENES),
    autoRotate: z.boolean(),
  }),
  'viewer.openWindow': z.object({ heroId: id, setId: id.nullable().optional() }),
  'draft.status': bracketSchema,
  'draft.sync': bracketSchema,
  'draft.analyze': z.object({
    bracket: bracketSchema,
    radiant: z.array(id).max(5),
    dire: z.array(id).max(5),
    bans: z.array(id).max(24),
    mySide: z.enum(['radiant', 'dire']),
    myPosition: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).nullable(),
    myHeroId: id.nullable(),
  }),
  'builds.recommend': z.object({
    heroId: id,
    enemies: z.array(id).max(5),
    position: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).nullable(),
    refresh: z.boolean().optional(),
  }),
  'live.status': z.void(),
  'live.state': z.void(),
  'live.installConfig': z.string().max(1000).nullable().optional(),
  'live.removeConfig': z.void(),
  'live.disableOtherConfig': z.object({ dotaPath: z.string().max(1000), file: z.string().max(260) }),
  'live.chooseDotaFolder': z.void(),
  'live.getDraftContext': z.void(),
  'live.setDraftContext': z.object({
    enemies: z.array(id).max(5),
    allies: z.array(id).max(5),
    mySide: z.enum(['radiant', 'dire']),
    myHeroId: id.nullable(),
    myPosition: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).nullable(),
  }),
  'live.benchmarks': id,
  'coach.toggle': z.void(),
  'coach.test': z.void(),
  'assets.status': z.void(),
  'assets.chooseDotaFolder': z.void(),
  'assets.recheck': z.void(),
  'matches.status': z.void(),
  'matches.sync': z.string().trim().min(2).max(200).optional(),
  'matches.list': z.object({
    heroId: id.nullable().optional(),
    won: z.boolean().nullable().optional(),
    limit: z.number().int().min(1).max(500),
    offset: z.number().int().min(0),
  }),
  'matches.get': id,
  'matches.fetchDetail': id,
  'matches.requestParse': id,
  'matches.clear': z.void(),
  'analytics.summary': z.object({
    heroId: id.nullable().optional(),
    laneRole: z.number().int().min(1).max(4).nullable().optional(),
    days: z.number().int().min(1).max(3650).nullable().optional(),
    rankedOnly: z.boolean().optional(),
  }),
  'analytics.compare': z.object({ a: id, b: id }),
  'analytics.coach': z.void(),
  'overlay.toggle': z.void(),
  'overlay.isVisible': z.void(),
  'overlay.setInteractive': z.boolean(),
  'overlay.resetPosition': z.void(),
  'settings.get': z.void(),
  'settings.set': settingsPatchSchema,
} as const;

export type Channel = keyof typeof contract;

export interface ContractOutputs {
  'app.info': AppInfo;
  'app.openLogs': void;
  'app.backupDatabase': { path: string } | null;
  'app.checkForUpdates': { status: 'disabled' | 'checking' | 'up-to-date' | 'available' | 'error'; message?: string };
  'app.openExternal': void;
  'data.update': DataUpdateResult;
  'heroes.list': HeroListItem[];
  'heroes.get': HeroDetail | null;
  'items.list': GameItemDto[];
  'cosmetics.search': CosmeticSearchResult;
  'cosmetics.get': CosmeticDetail | null;
  'cosmetics.forHero': HeroCosmeticsBundle;
  'cosmetics.heroSlotNames': string[];
  'cosmetics.toggleFavorite': boolean;
  'cosmetics.markViewed': void;
  'cosmetics.recent': CosmeticListItem[];
  'sets.list': CustomSetDto[];
  'sets.get': CustomSetDto | null;
  'sets.save': SaveSetResult;
  'sets.duplicate': CustomSetDto;
  'sets.delete': void;
  'sets.toggleFavorite': boolean;
  'inventory.status': InventoryStatus;
  'inventory.sync': InventorySyncResult;
  'inventory.clear': void;
  'collection.summary': CollectionSummary;
  'models.status': ModelLibraryStatus;
  'models.importFolder': ModelImportResult | null;
  'models.clear': void;
  'models.resolve': ResolvedLoadoutModels;
  'viewer.getPreset': ViewerPreset;
  'viewer.savePreset': ViewerPreset;
  'viewer.openWindow': void;
  'draft.status': DraftStatus;
  'draft.sync': SyncResult;
  'draft.analyze': DraftAnalysis;
  'builds.recommend': BuildResultDto;
  'live.status': LiveStatus;
  'live.state': LiveState | null;
  'live.installConfig': LiveStatus;
  'live.removeConfig': LiveStatus;
  'live.disableOtherConfig': LiveStatus;
  'live.chooseDotaFolder': string | null;
  'live.getDraftContext': DraftContext;
  'live.setDraftContext': DraftContext;
  'live.benchmarks': Benchmarks | null;
  'coach.toggle': boolean;
  'coach.test': CoachTip;
  'assets.status': GameIconsStatus;
  'assets.chooseDotaFolder': GameIconsStatus;
  'assets.recheck': GameIconsStatus;
  'matches.status': MatchesStatus;
  'matches.sync': MatchSyncResult;
  'matches.list': { total: number; rows: PlayerMatch[] };
  'matches.get': MatchView | null;
  'matches.fetchDetail': MatchView;
  'matches.requestParse': { requested: boolean; message: string };
  'matches.clear': void;
  'analytics.summary': AnalyticsSummary | null;
  'analytics.compare': { a: PlayerMatch; b: PlayerMatch; rows: CompareRow[] } | null;
  'analytics.coach': CoachReport | null;
  'overlay.toggle': boolean;
  'overlay.isVisible': boolean;
  'overlay.setInteractive': boolean;
  'overlay.resetPosition': void;
  'settings.get': AppSettings;
  'settings.set': AppSettings;
}

export type ChannelInput<C extends Channel> = z.input<(typeof contract)[C]>;
export type ChannelOutput<C extends Channel> = ContractOutputs[C];

/** Events pushed from main to renderer. */
export interface MainEvents {
  'data.progress': DataProgress;
  'navigate': string;
  'draft.progress': SyncProgress;
  'live.state': LiveState;
  'live.hero': { heroId: number; team: 'radiant' | 'dire' | null };
  'live.game': { running: boolean };
  'draft.context': DraftContext;
  'overlay.interactive': boolean;
  'overlay.visible': boolean;
  'matches.progress': MatchSyncProgress;
  'coach.tip': CoachTip;
  /** Settings changed in one window; the others update their copy. */
  'settings.changed': AppSettings;
  'matches.synced': MatchSyncResult;
}

/** Shape of window.api exposed by preload. */
export interface DesktopApi {
  invoke<C extends Channel>(channel: C, ...args: ChannelInput<C> extends void ? [] : [ChannelInput<C>]): Promise<ChannelOutput<C>>;
  on<E extends keyof MainEvents>(event: E, cb: (payload: MainEvents[E]) => void): () => void;
  logError(message: string, stack?: string): void;
  platform: string;
}

/** Errors crossing IPC are serialized with this prefix so the renderer can show a clean message. */
export const IPC_ERROR_PREFIX = 'DC_ERROR:';
