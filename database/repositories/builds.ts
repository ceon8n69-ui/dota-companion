import type { HeroInfo, ItemInfo, ProGame, TalentInfo, TimingRow } from '../../core/build-engine/types';
import type { AppDb } from '../client';

export function recentPatches(db: AppDb, n = 2): string[] {
  return (
    db.$client.prepare(`SELECT name FROM patches WHERE released_at IS NOT NULL ORDER BY released_at DESC LIMIT ?`).all(n) as Array<{
      name: string;
    }>
  ).map((r) => r.name);
}

export function getCache<T>(db: AppDb, heroId: number, kind: 'pro' | 'timings' | 'benchmarks'): { payload: T; patch: string; fetchedAt: number } | null {
  const r = db.$client
    .prepare(`SELECT payload, patch, fetched_at AS fetchedAt FROM build_cache WHERE hero_id = ? AND kind = ?`)
    .get(heroId, kind) as { payload: string; patch: string; fetchedAt: number } | undefined;
  return r ? { payload: JSON.parse(r.payload) as T, patch: r.patch, fetchedAt: r.fetchedAt } : null;
}

export function setCache(db: AppDb, heroId: number, kind: 'pro' | 'timings' | 'benchmarks', payload: unknown, patch: string, fetchedAt: number): void {
  db.$client
    .prepare(
      `INSERT INTO build_cache (hero_id, kind, payload, patch, fetched_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(hero_id, kind) DO UPDATE SET payload = excluded.payload, patch = excluded.patch, fetched_at = excluded.fetched_at`,
    )
    .run(heroId, kind, JSON.stringify(payload), patch, fetchedAt);
}

export function heroInfo(db: AppDb, heroId: number): HeroInfo | null {
  const h = db.$client
    .prepare(`SELECT id, localized_name AS name, roles, attack_type AS attackType, primary_attr AS primaryAttr FROM heroes WHERE id = ?`)
    .get(heroId) as { id: number; name: string; roles: string; attackType: string; primaryAttr: string } | undefined;
  if (!h) return null;
  const abilities = (
    db.$client
      .prepare(
        `SELECT a.key, a.name, a.description, a.behavior, a.damage_type AS damageType
         FROM hero_abilities ha JOIN abilities a ON a.key = ha.ability_key
         WHERE ha.hero_id = ? AND ha.kind = 'ability' ORDER BY ha.position`,
      )
      .all(heroId) as Array<{ key: string; name: string; description: string | null; behavior: string | null; damageType: string | null }>
  ).map((a) => ({ ...a, behavior: a.behavior ? (JSON.parse(a.behavior) as string | string[]) : null }));
  return { id: h.id, name: h.name, roles: JSON.parse(h.roles) as string[], attackType: h.attackType, primaryAttr: h.primaryAttr, abilities };
}

export function heroTalents(db: AppDb, heroId: number): TalentInfo[] {
  return (
    db.$client
      .prepare(
        `SELECT ha.ability_key AS key, coalesce(a.name, ha.ability_key) AS name, ha.level AS tier
         FROM hero_abilities ha LEFT JOIN abilities a ON a.key = ha.ability_key
         WHERE ha.hero_id = ? AND ha.kind = 'talent' ORDER BY ha.level, ha.position`,
      )
      .all(heroId) as Array<{ key: string; name: string; tier: number }>
  )
    .filter((t) => t.tier >= 1 && t.tier <= 4)
    .map((t) => ({ ...t, tier: t.tier as TalentInfo['tier'] }));
}

export function itemCatalog(db: AppDb): Map<string, ItemInfo> {
  const rows = db.$client.prepare(`SELECT key, name, cost, components, is_neutral AS isNeutral FROM items`).all() as Array<{
    key: string;
    name: string;
    cost: number | null;
    components: string | null;
    isNeutral: number;
  }>;
  return new Map(rows.map((r) => [r.key, { key: r.key, name: r.name, cost: r.cost, components: r.components ? (JSON.parse(r.components) as string[]) : null, isNeutral: !!r.isNeutral }]));
}

export function abilityIdMap(db: AppDb): Map<number, { key: string; name: string }> {
  const rows = db.$client.prepare(`SELECT ability_id AS id, key, name FROM abilities WHERE ability_id IS NOT NULL`).all() as Array<{
    id: number;
    key: string;
    name: string;
  }>;
  return new Map(rows.map((r) => [r.id, { key: r.key, name: r.name }]));
}
