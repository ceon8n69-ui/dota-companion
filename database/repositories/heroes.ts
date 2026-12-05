import { asc, eq } from 'drizzle-orm';
import type { AbilityDto, GameItemDto, HeroDetail, HeroListItem, SlotDto } from '../../core/contracts/api';
import type { AppDb } from '../client';
import { abilities, heroAbilities, heroes, items } from '../schema';
import { listHeroSlots } from './cosmetics';

export function listHeroes(db: AppDb): HeroListItem[] {
  const rows = db.$client
    .prepare(
      `SELECT h.id, h.npc_name AS npcName, h.short_name AS shortName, h.localized_name AS localizedName,
              h.primary_attr AS primaryAttr, h.attack_type AS attackType, h.roles,
              (SELECT count(*) FROM cosmetic_items c WHERE c.hero_id = h.id AND c.is_default = 0) AS cosmeticsCount
       FROM heroes h ORDER BY h.localized_name`,
    )
    .all() as Array<Omit<HeroListItem, 'roles'> & { roles: string }>;
  return rows.map((r) => ({ ...r, roles: JSON.parse(r.roles) as string[] }));
}

export function getHero(db: AppDb, id: number): HeroDetail | null {
  const h = db.select().from(heroes).where(eq(heroes.id, id)).get();
  if (!h) return null;
  const list = listHeroes(db).find((x) => x.id === id)!;
  const abil = db
    .select({
      key: heroAbilities.abilityKey,
      kind: heroAbilities.kind,
      level: heroAbilities.level,
      label: heroAbilities.label,
      position: heroAbilities.position,
      name: abilities.name,
      description: abilities.description,
      damageType: abilities.damageType,
      cooldown: abilities.cooldown,
      manaCost: abilities.manaCost,
      behavior: abilities.behavior,
      imagePath: abilities.imagePath,
    })
    .from(heroAbilities)
    .leftJoin(abilities, eq(abilities.key, heroAbilities.abilityKey))
    .where(eq(heroAbilities.heroId, id))
    .orderBy(asc(heroAbilities.kind), asc(heroAbilities.position))
    .all();

  const dto: AbilityDto[] = abil.map((a) => ({
    key: a.key,
    kind: a.kind,
    level: a.level,
    label: a.label,
    name: a.name ?? (a.kind === 'facet' ? (a.label?.split(' — ')[0] ?? a.key) : a.key),
    description: a.description ?? (a.kind === 'facet' ? (a.label?.split(' — ').slice(1).join(' — ') ?? null) : null),
    damageType: a.damageType ?? null,
    cooldown: a.cooldown ?? null,
    manaCost: a.manaCost ?? null,
    behavior: a.behavior ?? null,
    imagePath: a.imagePath ?? null,
  }));
  const slots: SlotDto[] = listHeroSlots(db, id);
  return { ...list, stats: h.stats, abilities: dto, slots, dataVersion: h.dataVersion };
}

export function listGameItems(db: AppDb): GameItemDto[] {
  return db
    .select({
      id: items.id,
      key: items.key,
      name: items.name,
      cost: items.cost,
      description: items.description,
      components: items.components,
      attributes: items.attributes,
      cooldown: items.cooldown,
      manaCost: items.manaCost,
      isNeutral: items.isNeutral,
    })
    .from(items)
    .orderBy(asc(items.name))
    .all();
}
