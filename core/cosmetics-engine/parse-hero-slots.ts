import { kvGet, kvObj, kvStr, parseKV, type KVObject } from '../kv/parse';
import type { SlotRecord } from '../patch-manager/types';
import { normalizeModelKey } from '../model-library/keys';
import { slotLabelEn, slotLabelRu } from './slot-labels';

function ids(v: string | undefined): number[] {
  if (!v) return [];
  return v
    .split(/[;,\s]+/)
    .map((x) => Number(x))
    .filter((x) => Number.isInteger(x) && x > 0);
}

/** Parse a hero script (scripts/npc/heroes/npc_dota_hero_*.txt): loadout slots and the base model path. */
export function parseHeroScript(scriptText: string, npcName: string, heroId: number): { slots: SlotRecord[]; modelPath: string | null } {
  const root = parseKV(scriptText);
  const heroesBlock = kvObj(root.DOTAHeroes) ?? root;
  const hero = kvObj(kvGet(heroesBlock, npcName));
  return { slots: readSlots(hero, npcName, heroId), modelPath: normalizeModelKey(kvStr(kvGet(hero, 'Model'))) };
}

/** Parse ItemSlots from a hero script. */
export function parseHeroSlots(scriptText: string, npcName: string, heroId: number): SlotRecord[] {
  return parseHeroScript(scriptText, npcName, heroId).slots;
}

function readSlots(hero: KVObject | undefined, npcName: string, heroId: number): SlotRecord[] {
  const itemSlots = kvObj(kvGet(hero, 'ItemSlots'));
  if (!itemSlots) return [];

  const out: SlotRecord[] = [];
  for (const raw of Object.values(itemSlots)) {
    const slot = kvObj(raw);
    if (!slot) continue;
    const slotName = kvStr(kvGet(slot, 'SlotName'));
    if (!slotName) continue;
    const canEquip = kvObj(kvGet(slot, 'CanEquipFromSlotType'));
    const canEquipFrom = canEquip
      ? Object.values(canEquip)
          .map((v) => kvObj(v))
          .filter((v): v is KVObject => !!v)
          .map((v) => ({
            slotType: kvStr(kvGet(v, 'SlotTypeName')) ?? '',
            inclusions: ids(kvStr(kvGet(v, 'ItemDefInclusions'))),
            exclusions: ids(kvStr(kvGet(v, 'ItemDefExclusions'))),
          }))
          .filter((v) => v.slotType)
      : null;
    out.push({
      heroId,
      slotName,
      slotIndex: Number(kvStr(kvGet(slot, 'SlotIndex')) ?? out.length),
      labelKey: kvStr(kvGet(slot, 'SlotText'))?.replace(/^#/, '') ?? null,
      labelRu: slotLabelRu(slotName),
      labelEn: slotLabelEn(slotName),
      displayInLoadout: kvStr(kvGet(slot, 'DisplayInLoadout')) !== '0',
      isPersonaSlot: /_persona_\d+$/.test(slotName),
      canEquipFrom: canEquipFrom && canEquipFrom.length ? canEquipFrom : null,
      sourceId: `d2vpkr:heroes/${npcName}:ItemSlots:${slotName}`,
    });
  }
  return out.sort((a, b) => a.slotIndex - b.slotIndex);
}
