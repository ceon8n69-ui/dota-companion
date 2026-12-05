import type {
  CollectionSummary,
  CosmeticDetail,
  CosmeticListItem,
  CosmeticSearch,
  CosmeticSearchResult,
  HeroCosmeticsBundle,
  OfficialSetDto,
  SlotDto,
} from '../../core/contracts/api';
import { cosmeticSearchSchema } from '../../core/contracts/api';
import type { CompatRule } from '../../core/cosmetics-engine/loadout';
import type { AppDb } from '../client';

/** Equippable hero cosmetic types (go into loadout slots). */
export const LOADOUT_TYPES = ['wearable', 'persona', 'taunt', 'effect'] as const;

const OWNERSHIP_SQL = `CASE
  WHEN c.is_default = 1 OR EXISTS (SELECT 1 FROM steam_inventory si WHERE si.item_id = c.id) THEN 'owned'
  WHEN c.obtainable = 0 THEN 'unavailable'
  WHEN @synced = 1 THEN 'not_owned'
  ELSE 'unknown' END`;

const LIST_COLUMNS = `c.id, c.name_en AS nameEn, c.name_ru AS nameRu, c.hero_id AS heroId, h.localized_name AS heroName,
  c.slot, c.type, c.rarity, c.rarity_rank AS rarityRank, c.image_inventory AS imageInventory,
  c.created_at AS createdAt, c.is_default AS isDefault, c.official_set_key AS officialSetKey,
  EXISTS (SELECT 1 FROM cosmetic_favorites f WHERE f.item_id = c.id) AS isFavorite,
  ${OWNERSHIP_SQL} AS ownership`;

type Row = Omit<CosmeticListItem, 'isDefault' | 'isFavorite'> & { isDefault: number; isFavorite: number };

const toItem = (r: Row): CosmeticListItem => ({ ...r, isDefault: !!r.isDefault, isFavorite: !!r.isFavorite });

export function inventorySynced(db: AppDb): boolean {
  return !!db.$client.prepare(`SELECT 1 FROM settings WHERE key = 'state:inventory'`).get();
}

export function searchCosmetics(db: AppDb, input: CosmeticSearch): CosmeticSearchResult {
  const f = cosmeticSearchSchema.parse(input);
  const where: string[] = [];
  const params: Record<string, unknown> = { synced: inventorySynced(db) ? 1 : 0 };

  if (f.heroId != null) {
    where.push('c.hero_id = @heroId');
    params.heroId = f.heroId;
  }
  if (f.slot) {
    where.push('c.slot = @slot');
    params.slot = f.slot;
  }
  if (f.rarities?.length) {
    where.push(`c.rarity IN (${f.rarities.map((_, i) => `@r${i}`).join(',')})`);
    f.rarities.forEach((r, i) => (params[`r${i}`] = r));
  }
  if (f.types?.length) {
    where.push(`c.type IN (${f.types.map((_, i) => `@t${i}`).join(',')})`);
    f.types.forEach((t, i) => (params[`t${i}`] = t));
  }
  if (f.query?.trim()) {
    where.push(`(c.name_en LIKE @q ESCAPE '\\' OR c.name_ru LIKE @q ESCAPE '\\' OR h.localized_name LIKE @q ESCAPE '\\')`);
    params.q = `%${f.query.trim().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  }
  if (f.favoritesOnly) where.push('EXISTS (SELECT 1 FROM cosmetic_favorites f2 WHERE f2.item_id = c.id)');
  if (f.officialSetKey) {
    where.push('c.official_set_key = @setKey');
    params.setKey = f.officialSetKey;
  }
  if (!f.includeDefaults) where.push('c.is_default = 0');

  const ownershipFilter = f.ownership ? `WHERE ownership = @ownership` : '';
  if (f.ownership) params.ownership = f.ownership;

  const order = {
    newest: 'createdAt IS NULL, createdAt DESC, id DESC',
    oldest: 'createdAt IS NULL, createdAt ASC, id ASC',
    rarity: 'rarityRank DESC, createdAt DESC, id DESC',
    name: 'nameEn COLLATE NOCASE ASC',
  }[f.sort];

  const base = `SELECT * FROM (
      SELECT ${LIST_COLUMNS} FROM cosmetic_items c LEFT JOIN heroes h ON h.id = c.hero_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ) ${ownershipFilter}`;

  const total = (db.$client.prepare(`SELECT count(*) AS n FROM (${base})`).get(params) as { n: number }).n;
  const rows = db.$client
    .prepare(`${base} ORDER BY ${order} LIMIT @limit OFFSET @offset`)
    .all({ ...params, limit: f.limit, offset: f.offset }) as Row[];
  return { items: rows.map(toItem), total };
}

export function getCosmeticsByIds(db: AppDb, ids: number[]): CosmeticListItem[] {
  if (!ids.length) return [];
  const params: Record<string, unknown> = { synced: inventorySynced(db) ? 1 : 0 };
  ids.forEach((id, i) => (params[`i${i}`] = id));
  const rows = db.$client
    .prepare(
      `SELECT ${LIST_COLUMNS} FROM cosmetic_items c LEFT JOIN heroes h ON h.id = c.hero_id
       WHERE c.id IN (${ids.map((_, i) => `@i${i}`).join(',')})`,
    )
    .all(params) as Row[];
  const byId = new Map(rows.map((r) => [r.id, toItem(r)]));
  return ids.map((id) => byId.get(id)).filter((x): x is CosmeticListItem => !!x);
}

export function getCosmetic(db: AppDb, id: number): CosmeticDetail | null {
  const base = getCosmeticsByIds(db, [id])[0];
  if (!base) return null;
  const extra = db.$client
    .prepare(
      `SELECT code_name AS codeName, description_en AS descriptionEn, prefab, has_model AS hasModel,
              changes_hero_model AS changesHeroModel, obtainable, bundle_item_ids AS bundleItemIds,
              source_id AS sourceId, data_version AS dataVersion
       FROM cosmetic_items WHERE id = ?`,
    )
    .get(id) as {
    codeName: string;
    descriptionEn: string | null;
    prefab: string;
    hasModel: number;
    changesHeroModel: number;
    obtainable: number;
    bundleItemIds: string | null;
    sourceId: string;
    dataVersion: string;
  };

  let officialSet: CosmeticDetail['officialSet'] = null;
  if (base.officialSetKey) {
    const s = db.$client
      .prepare(`SELECT key, name_en AS nameEn, item_ids AS itemIds FROM cosmetic_official_sets WHERE key = ?`)
      .get(base.officialSetKey) as { key: string; nameEn: string; itemIds: string } | undefined;
    if (s) officialSet = { key: s.key, nameEn: s.nameEn, items: getCosmeticsByIds(db, JSON.parse(s.itemIds)) };
  }
  const rules = db.$client
    .prepare(`SELECT item_id AS itemId, rule, target FROM cosmetic_compatibility WHERE item_id = ?`)
    .all(id) as CompatRule[];

  return {
    ...base,
    codeName: extra.codeName,
    descriptionEn: extra.descriptionEn,
    prefab: extra.prefab,
    hasModel: !!extra.hasModel,
    changesHeroModel: !!extra.changesHeroModel,
    obtainable: !!extra.obtainable,
    bundleItems: extra.bundleItemIds ? getCosmeticsByIds(db, JSON.parse(extra.bundleItemIds)) : [],
    officialSet,
    rules,
    sourceId: extra.sourceId,
    dataVersion: extra.dataVersion,
  };
}

export function listHeroSlots(db: AppDb, heroId: number): SlotDto[] {
  const rows = db.$client
    .prepare(
      `SELECT hero_id AS heroId, slot_name AS slotName, slot_index AS slotIndex, label_ru AS labelRu, label_en AS labelEn,
              display_in_loadout AS displayInLoadout, is_persona_slot AS isPersonaSlot, can_equip_from AS canEquipFrom
       FROM cosmetic_slots WHERE hero_id = ? ORDER BY slot_index`,
    )
    .all(heroId) as Array<
    Omit<SlotDto, 'displayInLoadout' | 'isPersonaSlot' | 'canEquipFrom'> & {
      displayInLoadout: number;
      isPersonaSlot: number;
      canEquipFrom: string | null;
    }
  >;
  return rows.map((r) => ({
    ...r,
    displayInLoadout: !!r.displayInLoadout,
    isPersonaSlot: !!r.isPersonaSlot,
    canEquipFrom: r.canEquipFrom ? JSON.parse(r.canEquipFrom) : null,
  }));
}

export function heroCosmeticsBundle(db: AppDb, heroId: number): HeroCosmeticsBundle {
  const params = { synced: inventorySynced(db) ? 1 : 0, heroId };
  const items = (
    db.$client
      .prepare(
        `SELECT ${LIST_COLUMNS} FROM cosmetic_items c LEFT JOIN heroes h ON h.id = c.hero_id
         WHERE c.hero_id = @heroId AND c.slot IS NOT NULL AND c.type IN (${LOADOUT_TYPES.map((t) => `'${t}'`).join(',')})
         ORDER BY c.is_default DESC, c.rarity_rank DESC, c.created_at DESC`,
      )
      .all(params) as Row[]
  ).map(toItem);
  const rules = db.$client
    .prepare(
      `SELECT r.item_id AS itemId, r.rule, r.target FROM cosmetic_compatibility r
       JOIN cosmetic_items c ON c.id = r.item_id WHERE c.hero_id = ?`,
    )
    .all(heroId) as CompatRule[];
  const officialSets = (
    db.$client
      .prepare(
        `SELECT key, name_en AS nameEn, name_ru AS nameRu, hero_id AS heroId, item_ids AS itemIds
         FROM cosmetic_official_sets WHERE hero_id = ? ORDER BY name_en`,
      )
      .all(heroId) as Array<Omit<OfficialSetDto, 'itemIds'> & { itemIds: string }>
  ).map((s) => ({ ...s, itemIds: JSON.parse(s.itemIds) as number[] }));
  return { heroId, slots: listHeroSlots(db, heroId), rules, items, officialSets };
}

export function distinctSlotNames(db: AppDb): string[] {
  return (
    db.$client
      .prepare(`SELECT DISTINCT slot FROM cosmetic_items WHERE slot IS NOT NULL AND hero_id IS NOT NULL ORDER BY slot`)
      .all() as Array<{ slot: string }>
  ).map((r) => r.slot);
}

export function toggleFavorite(db: AppDb, itemId: number): boolean {
  const exists = db.$client.prepare(`SELECT 1 FROM cosmetic_favorites WHERE item_id = ?`).get(itemId);
  if (exists) {
    db.$client.prepare(`DELETE FROM cosmetic_favorites WHERE item_id = ?`).run(itemId);
    return false;
  }
  const known = db.$client.prepare(`SELECT 1 FROM cosmetic_items WHERE id = ?`).get(itemId);
  if (!known) throw new Error(`Предмет ${itemId} не найден`);
  db.$client.prepare(`INSERT INTO cosmetic_favorites (item_id) VALUES (?)`).run(itemId);
  return true;
}

export function markViewed(db: AppDb, itemId: number): void {
  db.$client
    .prepare(
      `INSERT INTO cosmetic_recent_views (item_id, viewed_at) VALUES (?, unixepoch())
       ON CONFLICT(item_id) DO UPDATE SET viewed_at = unixepoch()`,
    )
    .run(itemId);
  db.$client
    .prepare(
      `DELETE FROM cosmetic_recent_views WHERE item_id NOT IN
       (SELECT item_id FROM cosmetic_recent_views ORDER BY viewed_at DESC, rowid DESC LIMIT 60)`,
    )
    .run();
}

export function recentViews(db: AppDb, limit = 24): CosmeticListItem[] {
  const ids = (
    db.$client
      .prepare(`SELECT item_id AS id FROM cosmetic_recent_views ORDER BY viewed_at DESC, rowid DESC LIMIT ?`)
      .all(limit) as Array<{ id: number }>
  ).map((r) => r.id);
  return getCosmeticsByIds(db, ids);
}

export function collectionSummary(db: AppDb): CollectionSummary {
  const synced = inventorySynced(db);
  const rows = db.$client
    .prepare(
      `SELECT ownership, count(*) AS n FROM (SELECT ${OWNERSHIP_SQL} AS ownership FROM cosmetic_items c WHERE c.is_default = 0)
       GROUP BY ownership`,
    )
    .all({ synced: synced ? 1 : 0 }) as Array<{ ownership: string; n: number }>;
  const by = Object.fromEntries(rows.map((r) => [r.ownership, r.n]));
  const count = (sql: string) => (db.$client.prepare(sql).get() as { n: number }).n;
  return {
    total: rows.reduce((a, r) => a + r.n, 0),
    owned: by.owned ?? 0,
    notOwned: by.not_owned ?? 0,
    unavailable: by.unavailable ?? 0,
    unknown: by.unknown ?? 0,
    favorites: count(`SELECT count(*) AS n FROM cosmetic_favorites`),
    customSets: count(`SELECT count(*) AS n FROM cosmetic_sets`),
    inventorySynced: synced,
  };
}
