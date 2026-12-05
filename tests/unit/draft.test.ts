import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeDraft, DraftModel, positionShares } from '../../core/draft-engine/engine';
import { daysForPatch, SQL, type HttpGet } from '../../core/draft-engine/opendota';
import { syncDraftStats } from '../../core/draft-engine/sync';
import type { DraftStats, HeroMeta } from '../../core/draft-engine/types';
import type { AppDb } from '../../database/client';
import * as repo from '../../database/repositories/draft';
import { ingestBundle } from '../../database/repositories/ingest';
import { loadSeed, openTempDb } from './helpers';

/** Real one-day sample (Divine–Immortal) captured from OpenDota Explorer. */
const fixture = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../fixtures/draft/divine-day.json'), 'utf8')) as {
  day: number;
  heroes: number[][];
  matchups: number[][];
  synergy: number[][];
};

const fixtureDay = () => ({
  heroes: fixture.heroes.map(([hero, games, wins]) => ({ hero, games, wins })),
  matchups: fixture.matchups.map(([a, b, games, aWins]) => ({ a, b, games, aWins })),
  synergy: fixture.synergy.map(([a, b, games, aWins]) => ({ a, b, games, aWins })),
});

/** Fake OpenDota that answers Explorer SQL with the fixture, recognising the query by its shape. */
const fakeOpenDota = (calls: string[]): HttpGet => async (url) => {
  const sql = decodeURIComponent(url.split('sql=')[1] ?? '');
  calls.push(sql);
  const d = fixtureDay();
  let rows: unknown[] = [];
  if (sql.includes('player_matches')) rows = [{ hero: 44, pos: 1, games: 30 }, { hero: 5, pos: 5, games: 25 }];
  else if (sql.includes('unnest(r) y WHERE x < y')) rows = d.synergy.map((r) => ({ a: r.a, b: r.b, games: r.games, a_wins: r.aWins }));
  else if (sql.includes('unnest(d) y')) rows = d.matchups.map((r) => ({ a: r.a, b: r.b, games: r.games, a_wins: r.aWins }));
  else rows = d.heroes;
  return { status: 200, json: { rows, err: null }, remainingMinute: 59, remainingDay: 2900 };
};

describe('draft data sync', () => {
  let db: AppDb;
  beforeAll(() => {
    db = openTempDb();
    ingestBundle(db, loadSeed(), 'seed');
  });

  it('computes the day window for a patch, capped', () => {
    const day = 86400;
    expect(daysForPatch(10 * day + 500, 12 * day + 10)).toEqual([10 * day, 11 * day, 12 * day]);
    expect(daysForPatch(0, 100 * day, 21)).toHaveLength(22);
    expect(SQL.matchups(day, 'divine_immortal')).toContain('avg_rank_tier >= 70 AND avg_rank_tier <= 89');
  });

  it('fetches missing days once and refreshes only unfinished ones', async () => {
    const calls: string[] = [];
    const store = {
      storedDays: (p: string, b: never) => repo.storedDays(db, p, b),
      storeDay: (...a: Parameters<typeof repo.storeDay> extends [unknown, ...infer R] ? R : never) => repo.storeDay(db, ...a),
      pruneOtherPatches: (p: string) => repo.pruneOtherPatches(db, p),
      storePositions: (r: Array<{ hero: number; pos: number; games: number }>, s: string) => repo.storePositions(db, r, s),
      positionsFetchedAt: () => repo.positionsFetchedAt(db),
    };
    const now = fixture.day + 2 * 86400 + 5 * 3600; // two full days + today
    const r1 = await syncDraftStats({ get: fakeOpenDota(calls), store, patch: '7.42', patchStart: fixture.day, bracket: 'divine_immortal', now });
    expect(r1).toMatchObject({ fetchedDays: 3, positionsUpdated: true, stoppedReason: null });
    expect(calls).toHaveLength(1 + 3 * 3);

    calls.length = 0;
    const r2 = await syncDraftStats({ get: fakeOpenDota(calls), store, patch: '7.42', patchStart: fixture.day, bracket: 'divine_immortal', now: now + 60 });
    expect(r2.fetchedDays).toBe(0); // today was fetched a minute ago
    expect(calls).toHaveLength(0);

    const stats = repo.loadDraftStats(db, '7.42', 'divine_immortal');
    expect(stats.days).toBe(3);
    expect(stats.heroes.get(14)).toEqual({ games: 11442 * 3, wins: 5401 * 3 });
    expect(stats.positions.get(44)?.[1]).toBe(30);
  });
});

describe('draft model on real data', () => {
  let stats: DraftStats;
  let heroes: HeroMeta[];
  let model: DraftModel;
  beforeAll(() => {
    const d = fixtureDay();
    stats = {
      patch: '7.42',
      bracket: 'divine_immortal',
      matches: Math.round(d.heroes.reduce((a, r) => a + r.games, 0) / 10),
      days: 1,
      heroes: new Map(d.heroes.map((r) => [r.hero, { games: r.games, wins: r.wins }])),
      matchups: new Map(d.matchups.map((r) => [`${r.a}:${r.b}`, { games: r.games, wins: r.aWins }])),
      synergy: new Map(d.synergy.map((r) => [`${r.a}:${r.b}`, { games: r.games, wins: r.aWins }])),
      positions: new Map([[44, [0, 30, 1, 0, 0, 0]]]),
    };
    const seed = loadSeed();
    heroes = seed.heroes.map((h) => ({ id: h.id, name: h.localizedName, roles: h.roles }));
    model = new DraftModel(stats, heroes);
  });

  it('reads matchups from either direction consistently', () => {
    const ab = model.matchup(14, 93);
    const ba = model.matchup(93, 14);
    expect(ab.games).toBe(926);
    expect(ab.rate + ba.rate).toBeCloseTo(1, 6);
    expect(ab.adv).toBeCloseTo(-ba.adv, 6);
  });

  it('shrinks small samples toward the expectation', () => {
    // 1 vs 44 synergy: only 19 games (12 wins); the residual stays small
    expect(Math.abs(model.synergy(1, 44).adv)).toBeLessThan(0.1);
  });

  it('team score is antisymmetric and win probability is sensible', () => {
    const r = [14, 26, 44, 5, 2];
    const d = [86, 93, 74, 1, 8];
    const s = model.teamScore(r, d);
    expect(model.teamScore(d, r)).toBeCloseTo(-s, 6);
    const a = analyzeDraft(model, { radiant: r, dire: d, bans: [], mySide: 'radiant', myPosition: null, myHeroId: 44 });
    expect(a.radiantWinProbability!).toBeGreaterThan(0.3);
    expect(a.radiantWinProbability!).toBeLessThan(0.7);
    expect(a.threats).toHaveLength(5);
    expect(a.threats[0].impact).toBeLessThanOrEqual(a.threats[4].impact);
    expect(a.suggestions).toHaveLength(0); // my team is full
  });

  it('suggests unpicked heroes with explanations, positions and confidence', () => {
    const a = analyzeDraft(model, { radiant: [14, 26], dire: [86, 93], bans: [1], mySide: 'radiant', myPosition: 1, myHeroId: null });
    expect(a.suggestions.length).toBeGreaterThan(5);
    const ids = a.suggestions.map((s) => s.heroId);
    expect(ids).not.toContain(14);
    expect(ids).not.toContain(1); // banned
    for (const s of a.suggestions) {
      expect(s.position).toBe(1);
      expect(s.positionFit).toBeGreaterThanOrEqual(0.12);
      expect(s.reasons.some((r) => r.kind === 'position')).toBe(true);
      expect(['high', 'medium', 'low']).toContain(s.confidence);
    }
    expect(a.suggestions[0].score).toBeGreaterThanOrEqual(a.suggestions[a.suggestions.length - 1].score);
    expect(a.sample).toEqual({ matches: stats.matches, days: 1 });
  });

  it('assigns distinct positions using roles and observed games', () => {
    const team = [44, 5, 14]; // PA, CM, Pudge
    const pos = model.assignPositions(team);
    expect(new Set(pos.map((p) => p.position)).size).toBe(3);
    expect(pos.find((p) => p.heroId === 44)!.position).toBe(1);
    expect([4, 5]).toContain(pos.find((p) => p.heroId === 5)!.position);
  });

  it('position prior favours carry/support roles', () => {
    const carry = positionShares({ id: 1, name: 'x', roles: ['Carry', 'Escape'] });
    const sup = positionShares({ id: 2, name: 'y', roles: ['Support', 'Disabler'] });
    expect(carry[1]).toBeGreaterThan(carry[5]);
    expect(sup[5] + sup[4]).toBeGreaterThan(sup[1] + sup[2]);
    expect(carry.slice(1).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });
});
