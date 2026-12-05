import { kvGet, kvObj, kvStr, parseKV, type KVObject } from '../kv/parse';
import type { CompatRecord, CosmeticRecord, OfficialSetRecord, SlotRecord } from '../patch-manager/types';
import { normalizeModelKey } from '../model-library/keys';
import { classifyCosmetic, RARITY_RANK } from './catalog';

export type Localization = Map<string, string>; // lower-cased token -> text

/** Parse items_<lang>.txt into a token map. */
export function parseLocalization(text: string): Localization {
  const root = parseKV(text);
  const lang = kvObj(kvGet(root, 'lang'));
  const tokens = kvObj(kvGet(lang, 'Tokens')) ?? {};
  const map: Localization = new Map();
  for (const [k, v] of Object.entries(tokens)) if (typeof v === 'string') map.set(k.toLowerCase(), v);
  return map;
}

function loc(map: Localization | undefined, token: string | undefined): string | undefined {
  if (!map || !token) return undefined;
  const key = token.replace(/^#/, '').toLowerCase();
  const v = map.get(key);
  return v && v.trim() ? v.trim() : undefined;
}

function resolvePrefabs(item: KVObject, prefabs: KVObject): KVObject {
  const names = (kvStr(item.prefab) ?? '').split(/\s+/).filter(Boolean);
  const merged: KVObject = Object.create(null);
  for (const name of names) {
    const p = kvObj(prefabs[name]);
    if (p) Object.assign(merged, resolvePrefabs(p, prefabs));
  }
  Object.assign(merged, item);
  return merged;
}

export interface ParseItemsGameInput {
  itemsGameText: string;
  locEn: Localization;
  locRu?: Localization;
  heroIdByNpc: Map<string, number>;
  slots: SlotRecord[];
}

export interface ParseItemsGameResult {
  cosmetics: CosmeticRecord[];
  compatibility: CompatRecord[];
  officialSets: OfficialSetRecord[];
}

export function parseItemsGame(input: ParseItemsGameInput): ParseItemsGameResult {
  const root = kvObj(parseKV(input.itemsGameText).items_game);
  if (!root) throw new Error('items_game.txt: missing root "items_game"');
  const prefabs = kvObj(root.prefabs) ?? {};
  const items = kvObj(root.items) ?? {};

  const cosmetics: CosmeticRecord[] = [];
  const compatibility: CompatRecord[] = [];
  const idByCodeName = new Map<string, number>();
  const bundleContents = new Map<number, string[]>();

  for (const [idStr, rawItem] of Object.entries(items)) {
    const id = Number(idStr);
    const own = kvObj(rawItem);
    if (!own || !Number.isInteger(id) || id <= 0) continue;
    const it = resolvePrefabs(own, prefabs);
    const codeName = kvStr(own.name) ?? '';
    if (codeName) idByCodeName.set(codeName.toLowerCase(), id);

    const prefab = (kvStr(own.prefab) ?? '').split(/\s+/)[0] ?? '';
    const usedBy = kvObj(it.used_by_heroes);
    const heroNpc = usedBy ? Object.keys(usedBy).find((k) => k.startsWith('npc_dota_hero_')) : undefined;
    const heroId = heroNpc ? input.heroIdByNpc.get(heroNpc) : undefined;
    let slot = kvStr(it.item_slot) ?? null;
    if (slot === 'none') slot = null;

    const type = classifyCosmetic(prefab, slot, heroId !== undefined);
    if (!type) continue;
    if (kvStr(it.hidden) === '1') continue;
    if (heroNpc && heroId === undefined) continue; // hero removed from game

    const nameEn = loc(input.locEn, kvStr(it.item_name)) ?? codeName;
    if (!nameEn || nameEn.startsWith('#')) continue;
    const rarity = kvStr(it.item_rarity) ?? 'common';

    const visuals = kvObj(it.visuals);
    let changesHeroModel = false;
    let replacementModel: string | null = null;
    const hiddenBodygroups: string[] = [];
    if (visuals) {
      for (const [k, v] of Object.entries(visuals)) {
        if (!k.startsWith('asset_modifier')) continue;
        const mod = kvObj(v);
        const modType = kvStr(mod?.type);
        const isHeroEntityModel = modType === 'entity_model' && !!heroNpc && kvStr(mod?.asset) === heroNpc;
        if (modType === 'hero_model_change' || isHeroEntityModel) {
          changesHeroModel = true;
          replacementModel ??= normalizeModelKey(kvStr(mod?.modifier));
        }
        if (modType === 'bodygroup_visibility' && kvStr(mod?.visible) !== '1') {
          const asset = kvStr(mod?.asset);
          if (asset) hiddenBodygroups.push(asset);
        }
      }
    }

    const bundle = kvObj(it.bundle);
    if (prefab === 'bundle' && bundle) bundleContents.set(id, Object.keys(bundle));

    const isDefault = prefab === 'default_item' || kvStr(it.baseitem) === '1';
    cosmetics.push({
      id,
      codeName,
      nameEn,
      nameRu: loc(input.locRu, kvStr(it.item_name)) ?? null,
      descriptionEn: loc(input.locEn, kvStr(it.item_description)) ?? null,
      heroId: heroId ?? null,
      heroNpc: heroNpc ?? null,
      slot,
      type,
      rarity,
      rarityRank: RARITY_RANK[rarity] ?? 0,
      prefab,
      imageInventory: kvStr(it.image_inventory) ?? null,
      officialSetKey: null,
      createdAt: kvStr(it.creation_date) ?? null,
      isDefault,
      isPersona: type === 'persona' || /_persona_\d+$/.test(slot ?? ''),
      changesHeroModel,
      hasModel: !!kvStr(it.model_player),
      modelPath: normalizeModelKey(kvStr(it.model_player)),
      obtainable: !isDefault && kvStr(it.hide_in_inventory) !== '1',
      bundleItemIds: null,
      sourceId: `d2vpkr:items_game:${id}`,
    });

    if (changesHeroModel && heroId !== undefined)
      compatibility.push({
        itemId: id,
        rule: 'replaces_hero_model',
        target: replacementModel ?? heroNpc!,
        sourceId: `d2vpkr:items_game:${id}:visuals`,
      });
    for (const bg of new Set(hiddenBodygroups))
      compatibility.push({ itemId: id, rule: 'hides_bodygroup', target: bg, sourceId: `d2vpkr:items_game:${id}:visuals` });
  }

  // Bundles -> contained item ids
  const byId = new Map(cosmetics.map((c) => [c.id, c]));
  for (const [bundleId, names] of bundleContents) {
    const rec = byId.get(bundleId);
    if (!rec) continue;
    const ids = names.map((n) => idByCodeName.get(n.toLowerCase())).filter((x): x is number => x !== undefined);
    rec.bundleItemIds = ids;
    if (rec.heroId === null) {
      const heroItem = ids.map((i) => byId.get(i)).find((c) => c?.heroId != null);
      if (heroItem) {
        rec.heroId = heroItem.heroId;
        rec.heroNpc = heroItem.heroNpc;
      }
    }
  }

  // Official sets
  const officialSets: OfficialSetRecord[] = [];
  const sets = kvObj(root.item_sets) ?? {};
  for (const [key, rawSet] of Object.entries(sets)) {
    const set = kvObj(rawSet);
    const members = kvObj(set?.items);
    if (!set || !members) continue;
    const ids = Object.keys(members)
      .map((n) => idByCodeName.get(n.toLowerCase()))
      .filter((x): x is number => x !== undefined && byId.has(x));
    if (!ids.length) continue;
    const storeBundle = kvStr(set.store_bundle);
    const bundleItemId = storeBundle ? (idByCodeName.get(storeBundle.toLowerCase()) ?? null) : null;
    const nameToken = kvStr(set.name);
    const heroId = ids.map((i) => byId.get(i)?.heroId).find((h) => h != null) ?? null;
    officialSets.push({
      key,
      nameEn: loc(input.locEn, nameToken) ?? storeBundle ?? key,
      nameRu: loc(input.locRu, nameToken) ?? null,
      heroId,
      itemIds: ids,
      bundleItemId: bundleItemId && byId.has(bundleItemId) ? bundleItemId : null,
      sourceId: `d2vpkr:items_game:item_sets:${key}`,
    });
    for (const i of ids) {
      const rec = byId.get(i)!;
      if (!rec.officialSetKey) rec.officialSetKey = key;
    }
  }

  compatibility.push(...buildPersonaRules(cosmetics, input.slots));
  return { cosmetics, compatibility, officialSets };
}

/**
 * Persona rules:
 *  - a persona (non-default persona_selector item) replaces the hero's regular loadout,
 *    so it excludes every regular (non-persona) wearable slot;
 *  - items for *_persona_N slots require that persona to be equipped.
 */
export function buildPersonaRules(cosmetics: CosmeticRecord[], slots: SlotRecord[]): CompatRecord[] {
  const rules: CompatRecord[] = [];
  const personasByHero = new Map<number, number[]>();
  for (const c of cosmetics) {
    if (c.type === 'persona' && !c.isDefault && c.heroId != null) {
      personasByHero.set(c.heroId, [...(personasByHero.get(c.heroId) ?? []), c.id]);
    }
  }
  const slotsByHero = new Map<number, SlotRecord[]>();
  for (const s of slots) slotsByHero.set(s.heroId, [...(slotsByHero.get(s.heroId) ?? []), s]);

  for (const [heroId, personaIds] of personasByHero) {
    const heroSlots = slotsByHero.get(heroId) ?? [];
    const regular = heroSlots.filter((s) => !s.isPersonaSlot && s.slotName !== 'persona_selector');
    for (const pid of personaIds) {
      for (const s of regular) {
        if (!hasPersonaCounterpart(s.slotName, heroSlots)) continue;
        rules.push({ itemId: pid, rule: 'excludes_slot', target: s.slotName, sourceId: `derived:persona:${heroId}` });
      }
    }
  }
  for (const c of cosmetics) {
    if (c.heroId == null || !c.slot || !/_persona_\d+$/.test(c.slot)) continue;
    for (const pid of personasByHero.get(c.heroId) ?? []) {
      rules.push({ itemId: c.id, rule: 'requires_persona', target: String(pid), sourceId: `derived:persona-slot:${c.slot}` });
    }
  }
  return rules;
}

function hasPersonaCounterpart(slotName: string, heroSlots: SlotRecord[]): boolean {
  return heroSlots.some((s) => s.slotName === `${slotName}_persona_1`);
}
