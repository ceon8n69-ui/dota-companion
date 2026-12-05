import type { AbilityRecord, HeroAbilityRecord, HeroRecord, ItemRecord, PatchRecord } from './types';

const SRC = 'dotaconstants';

type Json = Record<string, any>;

export function transformHeroes(heroesJson: Json): HeroRecord[] {
  return Object.values(heroesJson).map((h: Json) => {
    const npcName = String(h.name);
    return {
      id: Number(h.id),
      npcName,
      shortName: npcName.replace('npc_dota_hero_', ''),
      localizedName: String(h.localized_name),
      primaryAttr: String(h.primary_attr),
      attackType: String(h.attack_type),
      roles: Array.isArray(h.roles) ? h.roles.map(String) : [],
      stats: {
        baseHealth: num(h.base_health),
        baseMana: num(h.base_mana),
        baseArmor: num(h.base_armor),
        baseMr: num(h.base_mr),
        attackMin: num(h.base_attack_min),
        attackMax: num(h.base_attack_max),
        baseStr: num(h.base_str),
        baseAgi: num(h.base_agi),
        baseInt: num(h.base_int),
        strGain: num(h.str_gain),
        agiGain: num(h.agi_gain),
        intGain: num(h.int_gain),
        attackRange: num(h.attack_range),
        attackRate: num(h.attack_rate),
        moveSpeed: num(h.move_speed),
        turnRate: num(h.turn_rate),
        dayVision: num(h.day_vision),
        nightVision: num(h.night_vision),
        legs: num(h.legs),
      },
      sourceId: `${SRC}:heroes:${h.id}`,
    };
  });
}

export function transformItems(itemsJson: Json): ItemRecord[] {
  const out: ItemRecord[] = [];
  const seen = new Set<number>();
  for (const [key, it] of Object.entries(itemsJson) as [string, Json][]) {
    if (typeof it?.id !== 'number' || seen.has(it.id)) continue;
    if (key.startsWith('recipe_')) continue;
    seen.add(it.id);
    const desc = Array.isArray(it.abilities)
      ? it.abilities.map((a: Json) => `${a.title}: ${a.description}`).join('\n\n')
      : null;
    out.push({
      id: it.id,
      key,
      name: String(it.dname ?? key),
      cost: typeof it.cost === 'number' ? it.cost : null,
      description: desc || (typeof it.lore === 'string' ? it.lore : null),
      components: Array.isArray(it.components) ? it.components.filter(Boolean).map(String) : null,
      attributes: Array.isArray(it.attrib)
        ? it.attrib.map((a: Json) => ({ key: String(a.key), display: a.display, value: String(a.value) }))
        : null,
      cooldown: typeof it.cd === 'number' ? it.cd : null,
      manaCost: typeof it.mc === 'number' ? it.mc : null,
      isNeutral: typeof it.tier === 'number',
      imagePath: typeof it.img === 'string' ? it.img.split('?')[0] : null,
      sourceId: `${SRC}:items:${key}`,
    });
  }
  return out;
}

export function transformAbilities(
  abilitiesJson: Json,
  heroAbilitiesJson: Json,
  heroes: HeroRecord[],
  abilityIdsJson: Json = {},
): { abilities: AbilityRecord[]; heroAbilities: HeroAbilityRecord[] } {
  const idByKey = new Map<string, number>();
  for (const [id, key] of Object.entries(abilityIdsJson)) if (typeof key === 'string') idByKey.set(key, Number(id));
  const heroByNpc = new Map(heroes.map((h) => [h.npcName, h.id]));
  const needed = new Set<string>();
  const heroAbilities: HeroAbilityRecord[] = [];

  for (const [npc, def] of Object.entries(heroAbilitiesJson) as [string, Json][]) {
    const heroId = heroByNpc.get(npc);
    if (heroId === undefined) continue;
    (def.abilities ?? []).forEach((key: string, i: number) => {
      if (!key || key === 'generic_hidden' || key.startsWith('dota_empty_ability')) return;
      needed.add(key);
      heroAbilities.push({ heroId, abilityKey: key, kind: 'ability', position: i, level: null, label: null });
    });
    (def.talents ?? []).forEach((t: Json, i: number) => {
      needed.add(t.name);
      heroAbilities.push({ heroId, abilityKey: t.name, kind: 'talent', position: i, level: Number(t.level), label: null });
    });
    (def.facets ?? []).forEach((f: Json, i: number) => {
      if (f.deprecated === 'true' || f.deprecated === true) return;
      heroAbilities.push({
        heroId,
        abilityKey: String(f.name),
        kind: 'facet',
        position: i,
        level: null,
        label: [f.title, f.description].filter(Boolean).join(' — '),
      });
    });
  }

  const abilities: AbilityRecord[] = [];
  for (const key of needed) {
    const a: Json | undefined = abilitiesJson[key];
    if (!a) continue;
    abilities.push({
      key,
      abilityId: idByKey.get(key) ?? null,
      name: String(a.dname ?? key),
      description: typeof a.desc === 'string' ? a.desc : null,
      behavior: a.behavior ?? null,
      damageType: typeof a.dmg_type === 'string' ? a.dmg_type : null,
      cooldown: a.cd ?? null,
      manaCost: a.mc ?? null,
      imagePath: typeof a.img === 'string' ? a.img.split('?')[0] : null,
      sourceId: `${SRC}:abilities:${key}`,
    });
  }
  return { abilities, heroAbilities: heroAbilities.filter((r) => r.kind === 'facet' || needed.has(r.abilityKey)) };
}

export function transformPatches(patchJson: Json[]): PatchRecord[] {
  return patchJson.map((p) => ({
    name: String(p.name),
    releasedAt: p.date ? Math.floor(Date.parse(p.date) / 1000) : null,
    sourceId: `${SRC}:patch:${p.id ?? p.name}`,
  }));
}

export function latestPatch(patches: PatchRecord[]): string | null {
  if (!patches.length) return null;
  return [...patches].sort((a, b) => (b.releasedAt ?? 0) - (a.releasedAt ?? 0))[0].name;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
