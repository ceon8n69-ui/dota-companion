import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const now = sql`(unixepoch())`;

/* ───────────── Meta ───────────── */

/** Every import of game data creates a version row. Data rows reference it. */
export const dataVersions = sqliteTable('data_versions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  version: text('version').notNull().unique(),
  patch: text('patch'),
  origin: text('origin', { enum: ['seed', 'online'] }).notNull(),
  importedAt: integer('imported_at').notNull().default(now),
  isCurrent: integer('is_current', { mode: 'boolean' }).notNull().default(false),
  stats: text('stats', { mode: 'json' }).$type<Record<string, number>>(),
});

/** Raw upstream sources and what we last fetched from each. */
export const dataSources = sqliteTable('data_sources', {
  id: text('id').primaryKey(),
  url: text('url').notNull(),
  contentHash: text('content_hash'),
  etag: text('etag'),
  fetchedAt: integer('fetched_at'),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).notNull(),
  updatedAt: integer('updated_at').notNull().default(now),
});

/* ───────────── Dota data ───────────── */

export const patches = sqliteTable('patches', {
  name: text('name').primaryKey(),
  releasedAt: integer('released_at'),
  sourceId: text('source_id').notNull(),
  dataVersion: text('data_version').notNull(),
});

export const heroes = sqliteTable(
  'heroes',
  {
    id: integer('id').primaryKey(),
    npcName: text('npc_name').notNull().unique(),
    shortName: text('short_name').notNull(),
    localizedName: text('localized_name').notNull(),
    primaryAttr: text('primary_attr').notNull(),
    attackType: text('attack_type').notNull(),
    roles: text('roles', { mode: 'json' }).$type<string[]>().notNull(),
    stats: text('stats', { mode: 'json' }).$type<Record<string, number | null>>().notNull(),
    modelPath: text('model_path'),
    sourceId: text('source_id').notNull(),
    dataVersion: text('data_version').notNull(),
  },
  (t) => [index('heroes_name_idx').on(t.localizedName)],
);

export const items = sqliteTable('items', {
  id: integer('id').primaryKey(),
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  cost: integer('cost'),
  description: text('description'),
  components: text('components', { mode: 'json' }).$type<string[]>(),
  attributes: text('attributes', { mode: 'json' }).$type<Array<{ key: string; display?: string; value: string }>>(),
  cooldown: integer('cooldown'),
  manaCost: integer('mana_cost'),
  isNeutral: integer('is_neutral', { mode: 'boolean' }).notNull().default(false),
  imagePath: text('image_path'),
  sourceId: text('source_id').notNull(),
  dataVersion: text('data_version').notNull(),
});

export const abilities = sqliteTable('abilities', {
  key: text('key').primaryKey(),
  abilityId: integer('ability_id'),
  name: text('name').notNull(),
  description: text('description'),
  behavior: text('behavior', { mode: 'json' }).$type<string | string[]>(),
  damageType: text('damage_type'),
  cooldown: text('cooldown', { mode: 'json' }).$type<string | string[]>(),
  manaCost: text('mana_cost', { mode: 'json' }).$type<string | string[]>(),
  imagePath: text('image_path'),
  sourceId: text('source_id').notNull(),
  dataVersion: text('data_version').notNull(),
});

export const heroAbilities = sqliteTable(
  'hero_abilities',
  {
    heroId: integer('hero_id').notNull(),
    abilityKey: text('ability_key').notNull(),
    kind: text('kind', { enum: ['ability', 'talent', 'facet'] }).notNull(),
    position: integer('position').notNull(),
    level: integer('level'),
    label: text('label'),
  },
  (t) => [primaryKey({ columns: [t.heroId, t.abilityKey, t.kind] })],
);

/* ───────────── Cosmetics ───────────── */

export const cosmeticItems = sqliteTable(
  'cosmetic_items',
  {
    id: integer('id').primaryKey(), // Valve defindex
    codeName: text('code_name').notNull(),
    nameEn: text('name_en').notNull(),
    nameRu: text('name_ru'),
    descriptionEn: text('description_en'),
    heroId: integer('hero_id'),
    heroNpc: text('hero_npc'),
    slot: text('slot'),
    type: text('type').notNull(),
    rarity: text('rarity').notNull(),
    rarityRank: integer('rarity_rank').notNull(),
    prefab: text('prefab').notNull(),
    imageInventory: text('image_inventory'),
    officialSetKey: text('official_set_key'),
    createdAt: text('created_at'),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    isPersona: integer('is_persona', { mode: 'boolean' }).notNull().default(false),
    changesHeroModel: integer('changes_hero_model', { mode: 'boolean' }).notNull().default(false),
    hasModel: integer('has_model', { mode: 'boolean' }).notNull().default(false),
    modelPath: text('model_path'),
    obtainable: integer('obtainable', { mode: 'boolean' }).notNull().default(true),
    bundleItemIds: text('bundle_item_ids', { mode: 'json' }).$type<number[]>(),
    sourceId: text('source_id').notNull(),
    dataVersion: text('data_version').notNull(),
  },
  (t) => [
    index('cos_hero_slot_idx').on(t.heroId, t.slot),
    index('cos_type_idx').on(t.type),
    index('cos_rarity_idx').on(t.rarityRank),
    index('cos_created_idx').on(t.createdAt),
    index('cos_name_idx').on(t.nameEn),
  ],
);

export type CanEquipFrom = { slotType: string; inclusions: number[]; exclusions: number[] };

export const cosmeticSlots = sqliteTable(
  'cosmetic_slots',
  {
    heroId: integer('hero_id').notNull(),
    slotName: text('slot_name').notNull(),
    slotIndex: integer('slot_index').notNull(),
    labelKey: text('label_key'),
    labelRu: text('label_ru'),
    labelEn: text('label_en'),
    displayInLoadout: integer('display_in_loadout', { mode: 'boolean' }).notNull().default(true),
    isPersonaSlot: integer('is_persona_slot', { mode: 'boolean' }).notNull().default(false),
    canEquipFrom: text('can_equip_from', { mode: 'json' }).$type<CanEquipFrom[]>(),
    sourceId: text('source_id').notNull(),
    dataVersion: text('data_version').notNull(),
  },
  (t) => [primaryKey({ columns: [t.heroId, t.slotName] })],
);

export const cosmeticCompatibility = sqliteTable(
  'cosmetic_compatibility',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    itemId: integer('item_id').notNull(),
    rule: text('rule', { enum: ['requires_persona', 'excludes_slot', 'replaces_hero_model', 'hides_bodygroup'] }).notNull(),
    target: text('target').notNull(),
    sourceId: text('source_id').notNull(),
    dataVersion: text('data_version').notNull(),
  },
  (t) => [index('compat_item_idx').on(t.itemId)],
);

/** Official Valve sets (item_sets in items_game). */
export const cosmeticOfficialSets = sqliteTable('cosmetic_official_sets', {
  key: text('key').primaryKey(),
  nameEn: text('name_en').notNull(),
  nameRu: text('name_ru'),
  heroId: integer('hero_id'),
  itemIds: text('item_ids', { mode: 'json' }).$type<number[]>().notNull(),
  bundleItemId: integer('bundle_item_id'),
  sourceId: text('source_id').notNull(),
  dataVersion: text('data_version').notNull(),
});

/** User-built loadouts ("комплекты"). */
export const cosmeticSets = sqliteTable(
  'cosmetic_sets',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    heroId: integer('hero_id').notNull(),
    name: text('name').notNull(),
    isFavorite: integer('is_favorite', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull().default(now),
    updatedAt: integer('updated_at').notNull().default(now),
  },
  (t) => [index('sets_hero_idx').on(t.heroId)],
);

export const cosmeticSetItems = sqliteTable(
  'cosmetic_set_items',
  {
    setId: integer('set_id')
      .notNull()
      .references(() => cosmeticSets.id, { onDelete: 'cascade' }),
    slotName: text('slot_name').notNull(),
    itemId: integer('item_id').notNull(),
  },
  (t) => [primaryKey({ columns: [t.setId, t.slotName] })],
);

export const cosmeticFavorites = sqliteTable('cosmetic_favorites', {
  itemId: integer('item_id').primaryKey(),
  createdAt: integer('created_at').notNull().default(now),
});

export const cosmeticRecentViews = sqliteTable('cosmetic_recent_views', {
  itemId: integer('item_id').primaryKey(),
  viewedAt: integer('viewed_at').notNull().default(now),
});

export const steamInventory = sqliteTable(
  'steam_inventory',
  {
    assetId: text('asset_id').primaryKey(),
    steamId: text('steam_id').notNull(),
    itemId: integer('item_id'), // matched cosmetic defindex, null when unmatched
    marketHashName: text('market_hash_name').notNull(),
    iconUrl: text('icon_url'),
    tradable: integer('tradable', { mode: 'boolean' }).notNull().default(false),
    syncedAt: integer('synced_at').notNull().default(now),
  },
  (t) => [index('inv_item_idx').on(t.itemId), uniqueIndex('inv_asset_owner').on(t.steamId, t.assetId)],
);

/**
 * 3D model files the user imported from legally obtained exports (stage 4).
 * Keyed by the game model path (e.g. models/heroes/axe/axe), so one file serves every item that uses it.
 * Files stay where the user keeps them; the app only indexes them.
 */
export const modelAssets = sqliteTable(
  'model_assets',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    modelKey: text('model_key').notNull(),
    format: text('format').notNull(),
    localPath: text('local_path').notNull(),
    sizeBytes: integer('size_bytes'),
    license: text('license').notNull(),
    sourceUrl: text('source_url'),
    addedAt: integer('added_at').notNull().default(now),
  },
  (t) => [uniqueIndex('model_assets_key').on(t.modelKey)],
);

export const viewerPresets = sqliteTable('viewer_presets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  lighting: text('lighting').notNull(),
  background: text('background').notNull(),
  camera: text('camera', { mode: 'json' }).$type<{ position: number[]; target: number[] }>(),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
});

/* ───────── Draft statistics (stage 5): daily aggregates from OpenDota ───────── */

export const draftStatDays = sqliteTable(
  'draft_stat_days',
  {
    patch: text('patch').notNull(),
    bracket: text('bracket').notNull(),
    day: integer('day').notNull(), // UTC day start, unix seconds
    matches: integer('matches').notNull(),
    complete: integer('complete', { mode: 'boolean' }).notNull(),
    fetchedAt: integer('fetched_at').notNull(),
    source: text('source').notNull(),
  },
  (t) => [primaryKey({ columns: [t.patch, t.bracket, t.day] })],
);

export const draftHeroStats = sqliteTable(
  'draft_hero_stats',
  {
    patch: text('patch').notNull(),
    bracket: text('bracket').notNull(),
    day: integer('day').notNull(),
    heroId: integer('hero_id').notNull(),
    games: integer('games').notNull(),
    wins: integer('wins').notNull(),
  },
  (t) => [primaryKey({ columns: [t.patch, t.bracket, t.day, t.heroId] })],
);

export const draftMatchups = sqliteTable(
  'draft_matchups',
  {
    patch: text('patch').notNull(),
    bracket: text('bracket').notNull(),
    day: integer('day').notNull(),
    heroA: integer('hero_a').notNull(),
    heroB: integer('hero_b').notNull(),
    games: integer('games').notNull(),
    aWins: integer('a_wins').notNull(),
  },
  (t) => [primaryKey({ columns: [t.patch, t.bracket, t.day, t.heroA, t.heroB] })],
);

export const draftSynergy = sqliteTable(
  'draft_synergy',
  {
    patch: text('patch').notNull(),
    bracket: text('bracket').notNull(),
    day: integer('day').notNull(),
    heroA: integer('hero_a').notNull(),
    heroB: integer('hero_b').notNull(),
    games: integer('games').notNull(),
    aWins: integer('a_wins').notNull(),
  },
  (t) => [primaryKey({ columns: [t.patch, t.bracket, t.day, t.heroA, t.heroB] })],
);

export const heroPositions = sqliteTable(
  'hero_positions',
  {
    heroId: integer('hero_id').notNull(),
    position: integer('position').notNull(),
    games: integer('games').notNull(),
    fetchedAt: integer('fetched_at').notNull(),
    source: text('source').notNull(),
  },
  (t) => [primaryKey({ columns: [t.heroId, t.position] })],
);

/** Cached per-hero build data from OpenDota (stage 6). */
export const buildCache = sqliteTable(
  'build_cache',
  {
    heroId: integer('hero_id').notNull(),
    kind: text('kind').notNull(), // 'pro' | 'timings'
    payload: text('payload', { mode: 'json' }).notNull(),
    patch: text('patch').notNull(),
    fetchedAt: integer('fetched_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.heroId, t.kind] })],
);

/* ───────────── Match history & analytics (stage 8) ───────────── */

export const playerProfiles = sqliteTable('player_profiles', {
  accountId: integer('account_id').primaryKey(),
  name: text('name'),
  avatar: text('avatar'),
  rankTier: integer('rank_tier'),
  lastSyncAt: integer('last_sync_at'),
  fetchedAt: integer('fetched_at').notNull(),
});

/** One row per match of a tracked account. `data` holds the normalized PlayerMatch. */
export const playerMatches = sqliteTable(
  'player_matches',
  {
    accountId: integer('account_id').notNull(),
    matchId: integer('match_id').notNull(),
    heroId: integer('hero_id').notNull(),
    startTime: integer('start_time').notNull(),
    won: integer('won'),
    lobbyType: integer('lobby_type'),
    hasDetails: integer('has_details').notNull().default(0),
    data: text('data', { mode: 'json' }).notNull(),
    importedAt: integer('imported_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.matchId] }), index('player_matches_time_idx').on(t.accountId, t.startTime)],
);

/** Full match payload (normalized MatchDetail) fetched on demand or for recent matches. */
export const matchDetails = sqliteTable('match_details', {
  matchId: integer('match_id').primaryKey(),
  parsed: integer('parsed').notNull().default(0),
  data: text('data', { mode: 'json' }).notNull(),
  fetchedAt: integer('fetched_at').notNull(),
});
