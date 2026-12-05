import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { inferRole, recommendBuild } from '../../core/build-engine/engine';
import { proGamesSql } from '../../core/build-engine/opendota';
import { enemyProfile, heroTraits } from '../../core/build-engine/traits';
import type { ProGame, TimingRow } from '../../core/build-engine/types';
import type { AppDb } from '../../database/client';
import * as repo from '../../database/repositories/builds';
import { ingestBundle } from '../../database/repositories/ingest';
import { loadSeed, openTempDb } from './helpers';

const fx = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../fixtures/builds/pa.json'), 'utf8')) as {
  pro: Array<{ w: number; s: number[]; p: Array<[string, number]> }>;
  timings: Array<[string, number, number, number]>;
};
export const fixturePro = (): ProGame[] => fx.pro.map((g) => ({ win: !!g.w, skills: g.s, purchases: g.p.map(([key, time]) => ({ key, time })) }));
export const fixtureTimings = (): TimingRow[] => fx.timings.map(([item, time, games, wins]) => ({ item, time, games, wins }));

const H = { PA: 44, LION: 26, RIKI: 32, PL: 12, WR: 21, LINA: 25, NECRO: 36, BROOD: 61, CM: 5 };

describe('build assistant', () => {
  let db: AppDb;
  const hero = (id: number) => repo.heroInfo(db, id)!;
  beforeAll(() => {
    db = openTempDb();
    ingestBundle(db, loadSeed(), 'seed');
  });

  it('derives enemy traits from current ability texts', () => {
    const kinds = (id: number) => new Set(heroTraits(hero(id)).map((t) => t.kind));
    expect(kinds(H.LION).has('disable')).toBe(true);
    expect(kinds(H.LION).has('targetedDisable')).toBe(true);
    expect(kinds(H.LION).has('magicDamage')).toBe(true);
    expect(kinds(H.RIKI).has('invisibility')).toBe(true);
    expect(kinds(H.PA).has('evasion')).toBe(true);
    expect(kinds(H.PL).has('illusions')).toBe(true);
    expect(kinds(H.BROOD).has('summons')).toBe(true);
    expect(kinds(H.NECRO).has('healing')).toBe(true);
    const p = enemyProfile([hero(H.LION), hero(H.RIKI)]);
    expect(p.explain('invisibility')).toContain('Riki');
  });

  it('infers role from position or hero roles', () => {
    expect(inferRole(hero(H.CM), null)).toBe('support');
    expect(inferRole(hero(H.PA), null)).toBe('core');
    expect(inferRole(hero(H.PA), 5)).toBe('support');
  });

  it('builds the popular build, skills and talents from real pro games', () => {
    const rec = recommendBuild({
      hero: hero(H.PA),
      enemies: [],
      position: 1,
      items: repo.itemCatalog(db),
      abilityKeyById: repo.abilityIdMap(db),
      talents: repo.heroTalents(db, H.PA),
      pro: fixturePro(),
      timings: fixtureTimings(),
      patchNote: 'test',
    });
    const core = rec.core.map((i) => i.key);
    expect(rec.early.map((i) => i.key)).toContain('power_treads');
    expect(core.slice(0, 2)).toEqual(['bfury', 'black_king_bar']); // ordered by median purchase time
    expect(core).toContain('desolator');
    expect(core).not.toContain('pers'); // component of Battle Fury, filtered out
    expect(rec.starting.map((i) => i.key)).toContain('tango');
    const bkb = rec.core.find((i) => i.key === 'black_king_bar')!;
    expect(bkb.share).toBe(1);
    expect(bkb.publicGames).toBe(459 + 452);
    expect(rec.skills[0].abilityKey).toBe('phantom_assassin_stifling_dagger');
    expect(rec.skills.find((s) => s.level === 6)!.abilityKey).toBe('phantom_assassin_coup_de_grace');
    expect(rec.talents).toHaveLength(4);
    expect(rec.talents.every((t) => t.options.length === 2)).toBe(true);
    expect(rec.talents.some((t) => t.recommended)).toBe(true);
    expect(rec.notes.join(' ')).toContain('Добавьте героев соперника');
  });

  it('explains situational items against a concrete draft', () => {
    const rec = recommendBuild({
      hero: hero(H.PA),
      enemies: [H.LION, H.RIKI, H.PL, H.LINA, H.NECRO].map(hero),
      position: 1,
      items: repo.itemCatalog(db),
      abilityKeyById: repo.abilityIdMap(db),
      talents: repo.heroTalents(db, H.PA),
      pro: fixturePro(),
      timings: fixtureTimings(),
      patchNote: 'test',
    });
    const keys = rec.situational.map((s) => s.key);
    expect(keys).toContain('black_king_bar');
    expect(keys).toContain('bfury'); // melee PA vs Phantom Lancer illusions
    expect(keys).toContain('dust'); // Riki
    expect(keys).not.toContain('gem'); // support item, PA plays core here
    const bkb = rec.situational.find((s) => s.key === 'black_king_bar')!;
    expect(bkb.reasons.join(' ')).toContain('Lion');
    expect(bkb.reasons.join(' ')).toMatch(/часто его собирает/);
    expect(rec.priority.some((p) => p.phase === 'situational' || p.key === 'black_king_bar')).toBe(true);
  });

  it('does not invent a core build without data', () => {
    const rec = recommendBuild({
      hero: hero(H.CM),
      enemies: [hero(H.RIKI)],
      position: 5,
      items: repo.itemCatalog(db),
      abilityKeyById: repo.abilityIdMap(db),
      talents: repo.heroTalents(db, H.CM),
      pro: [],
      timings: [],
      patchNote: 'test',
    });
    expect(rec.core).toHaveLength(0);
    expect(rec.skills).toHaveLength(0);
    expect(rec.notes.join(' ')).toContain('Мало про-матчей');
    expect(rec.situational.map((s) => s.key)).toContain('gem');
  });

  it('builds a safe SQL query', () => {
    expect(proGamesSql(44, ["7.42'; drop table x", '7.41'])).toContain("IN ('7.42droptablex', '7.41')");
  });
});
