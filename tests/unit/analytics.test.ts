import { beforeAll, describe, expect, it } from 'vitest';
import { buildCoachReport } from '../../core/analytics-engine/coach';
import { normalizeMatchDetail, normalizePlayerMatch, playerMatchesUrl, toAccountId } from '../../core/analytics-engine/opendota';
import { aggregate, compareMatches, itemEffects, summarize } from '../../core/analytics-engine/stats';
import { PRIVATE_HISTORY_HINT, syncPlayerMatches, type MatchStore } from '../../core/analytics-engine/sync';
import type { ItemRef, MatchDetail, PlayerMatch } from '../../core/analytics-engine/types';
import type { HttpGet } from '../../core/draft-engine/opendota';
import type { AppDb } from '../../database/client';
import { ingestBundle } from '../../database/repositories/ingest';
import * as repo from '../../database/repositories/matches';
import { loadSeed, openTempDb } from './helpers';

const ACC = 22202;
const I = { BLINK: 1, WAND: 36, TREADS: 63, BKB: 116, BUTTERFLY: 139, BFURY: 145, MANTA: 147, DESO: 168 };
const ITEMS = new Map<number, ItemRef>([
  [1, { id: 1, key: 'blink', name: 'Blink Dagger', cost: 2250 }],
  [36, { id: 36, key: 'magic_wand', name: 'Magic Wand', cost: 460 }],
  [63, { id: 63, key: 'power_treads', name: 'Power Treads', cost: 1400 }],
  [116, { id: 116, key: 'black_king_bar', name: 'Black King Bar', cost: 4050 }],
  [139, { id: 139, key: 'butterfly', name: 'Butterfly', cost: 5000 }],
  [145, { id: 145, key: 'bfury', name: 'Battle Fury', cost: 3900 }],
  [147, { id: 147, key: 'manta', name: 'Manta Style', cost: 4550 }],
  [168, { id: 168, key: 'desolator', name: 'Desolator', cost: 3500 }],
]);

/** Raw row in the shape OpenDota returns from /players/{id}/matches with our projection. */
function rawRow(o: Partial<Record<string, unknown>> & { match_id: number }): Record<string, unknown> {
  return {
    player_slot: 1,
    radiant_win: true,
    hero_id: 1,
    start_time: 1_760_000_000 + o.match_id * 3600,
    duration: 2400,
    game_mode: 22,
    lobby_type: 7,
    kills: 8,
    deaths: 4,
    assists: 6,
    gold_per_min: 600,
    xp_per_min: 650,
    last_hits: 300,
    denies: 10,
    hero_damage: 20000,
    tower_damage: 5000,
    hero_healing: 0,
    level: 24,
    lane_role: null,
    is_roaming: null,
    party_size: 1,
    average_rank: 75,
    leaver_status: 0,
    item_0: I.BFURY,
    item_1: I.TREADS,
    item_2: I.MANTA,
    item_3: 0,
    item_4: I.WAND,
    item_5: 0,
    item_neutral: 0,
    purchase: null,
    purchase_time: null,
    heroes: {
      '0': { account_id: 1, hero_id: 5 },
      '1': { account_id: ACC, hero_id: 1 },
      '2': { account_id: null, hero_id: 2 },
      '3': { account_id: null, hero_id: 3 },
      '4': { account_id: null, hero_id: 4 },
      '128': { account_id: null, hero_id: 26 },
      '129': { account_id: null, hero_id: 44 },
      '130': { account_id: null, hero_id: 6 },
      '131': { account_id: null, hero_id: 7 },
      '132': { account_id: null, hero_id: 8 },
    },
    ...o,
  };
}

const pm = (o: Partial<Record<string, unknown>> & { match_id: number }) => normalizePlayerMatch(rawRow(o), ACC)!;

/** Deterministic history: AM wins 80%, Lion 20%, losses with many deaths. */
function history(n: number): PlayerMatch[] {
  const out: PlayerMatch[] = [];
  for (let i = 1; i <= n; i++) {
    const am = i % 2 === 0;
    const win = am ? i % 10 !== 0 : i % 5 === 1;
    out.push(
      pm({
        match_id: i,
        hero_id: am ? 1 : 26,
        radiant_win: win,
        deaths: win ? 3 : 11,
        party_size: 1,
        purchase: am ? { bfury: 1, power_treads: 1 } : null,
        purchase_time: am ? { bfury: win ? 840 : 1200, power_treads: 420 } : null,
        item_0: am ? I.BFURY : I.BLINK,
      }),
    );
  }
  return out;
}

describe('analytics: OpenDota normalization', () => {
  it('converts SteamID64, profile links and account ids', () => {
    expect(toAccountId('76561197960287930')).toBe(22202);
    expect(toAccountId('https://steamcommunity.com/profiles/76561197960287930/')).toBe(22202);
    expect(toAccountId('22202')).toBe(22202);
    expect(toAccountId('https://steamcommunity.com/id/gabelogannewell')).toBeNull();
    expect(toAccountId('0')).toBeNull();
  });

  it('requests every projected column and an incremental date window', () => {
    const url = new URL(playerMatchesUrl('https://api.opendota.com/api', ACC, 3));
    expect(url.pathname).toBe('/api/players/22202/matches');
    expect(url.searchParams.getAll('project')).toContain('heroes');
    expect(url.searchParams.getAll('project')).toContain('purchase_time');
    expect(url.searchParams.get('date')).toBe('3');
    expect(new URL(playerMatchesUrl('x://h', ACC, null)).searchParams.has('date')).toBe(false);
  });

  it('normalizes a player match row with allies and enemies from the slot map', () => {
    const m = pm({ match_id: 10 });
    expect(m.isRadiant).toBe(true);
    expect(m.won).toBe(true);
    expect(m.items).toEqual([I.BFURY, I.TREADS, I.MANTA, I.WAND]);
    expect(m.neutralItem).toBeNull();
    expect(m.allies.sort()).toEqual([2, 3, 4, 5]);
    expect(m.enemies.sort((a, b) => a - b)).toEqual([6, 7, 8, 26, 44]);
    const dire = pm({ match_id: 11, player_slot: 130, radiant_win: true });
    expect(dire.isRadiant).toBe(false);
    expect(dire.won).toBe(false);
    expect(pm({ match_id: 12, radiant_win: null }).won).toBeNull();
    expect(normalizePlayerMatch({ match_id: 1 }, ACC)).toBeNull();
  });

  it('normalizes a match payload with purchase log, benchmarks and estimated positions', () => {
    const d = normalizeMatchDetail({
      match_id: 99,
      version: 22,
      radiant_win: false,
      duration: 2000,
      start_time: 1,
      patch: 58,
      radiant_score: 20,
      dire_score: 31,
      radiant_gold_adv: [0, 100, -400],
      players: [
        {
          player_slot: 1,
          account_id: ACC,
          personaname: 'me',
          hero_id: 1,
          kills: 3,
          deaths: 9,
          assists: 2,
          gold_per_min: 410,
          net_worth: 14000,
          item_0: I.BFURY,
          backpack_0: I.WAND,
          lane_role: 1,
          position_est: 1,
          purchase_log: [{ time: -60, key: 'tango' }, { time: 900, key: 'bfury' }, { time: 1 }],
          ability_upgrades_arr: [5003, 5004],
          benchmarks: { gold_per_min: { raw: 410, pct: 0.12 }, deaths_per_min: { raw: 0.27, pct: 0.05 } },
        },
        { player_slot: 128, hero_id: 26, account_id: null, purchase_log: null },
      ],
    })!;
    expect(d.parsed).toBe(true);
    const me = d.players[0];
    expect(me.isRadiant).toBe(true);
    expect(me.position).toBe(1);
    expect(me.purchaseLog).toEqual([
      { time: -60, key: 'tango' },
      { time: 900, key: 'bfury' },
    ]);
    expect(me.backpack).toEqual([I.WAND]);
    expect(me.benchmarks!.gold_per_min.pct).toBe(0.12);
    expect(d.players[1].isRadiant).toBe(false);
    expect(d.players[1].purchaseLog).toBeNull();
  });
});

describe('analytics: statistics', () => {
  it('aggregates win rate, KDA and per-minute values; unknown results are not counted', () => {
    const ms = [pm({ match_id: 1, radiant_win: true }), pm({ match_id: 2, radiant_win: false, deaths: 6 }), pm({ match_id: 3, radiant_win: null })];
    const a = aggregate(ms);
    expect(a.matches).toBe(3);
    expect(a.wins).toBe(1);
    expect(a.winrate).toBe(0.5);
    expect(a.kda).toBeCloseTo((14 * 3) / 14);
    expect(a.lastHitsPerMin).toBeCloseTo(7.5);
    expect(a.gpm).toBe(600);
  });

  it('compares item win rates within the same hero and uses parsed purchase times', () => {
    const hist = history(40);
    const fx = itemEffects(hist, ITEMS, 3);
    const bf = fx.find((x) => x.key === 'bfury')!;
    expect(bf.matches).toBe(20);
    expect(bf.winrateWithout).toBeNull(); // every AM game had Battle Fury
    expect(bf.avgMinute).toBeCloseTo((16 * 14 + 4 * 20) / 20);
    expect(fx.some((x) => x.key === 'magic_wand')).toBe(false); // cheap items are ignored
  });

  it('summarizes heroes, matchups, durations and builds', () => {
    const s = summarize(history(60), {}, ITEMS, 1_760_000_000 + 61 * 3600);
    expect(s.total.matches).toBe(60);
    expect(s.byHero.map((h) => h.key).sort()).toEqual([1, 26]);
    const am = s.byHero.find((h) => h.key === 1)!;
    expect(am.winrate).toBeCloseTo(24 / 30);
    expect(s.trend.length).toBe(3);
    expect(s.builds[0].heroId).toBe(1);
    expect(s.builds[0].items).toEqual([I.BFURY, I.MANTA].sort((a, b) => a - b));
    // Every match had the same enemies, so no matchup deviates from the average.
    expect(s.vsEnemies.best).toEqual([]);
    const filtered = summarize(history(60), { heroId: 26 }, ITEMS);
    expect(filtered.total.matches).toBe(30);
  });

  it('compares two matches metric by metric', () => {
    const rows = compareMatches(pm({ match_id: 1 }), pm({ match_id: 2, deaths: 9, gold_per_min: 450 }));
    expect(rows.find((r) => r.key === 'gpm')!.diff).toBe(-150);
    expect(rows.find((r) => r.key === 'deaths')!.higherIsBetter).toBe(false);
  });
});

describe('analytics: AI Coach', () => {
  const name = (id: number) => ({ 1: 'Anti-Mage', 26: 'Lion' })[id] ?? String(id);

  it('refuses to draw conclusions from too few matches', () => {
    const r = buildCoachReport(history(10), new Map(), ITEMS, name);
    expect(r.enough).toBe(false);
    expect(r.findings).toEqual([]);
    expect(r.limits[0]).toMatch(/минимум 20/);
  });

  it('reports hero pool, deaths and item timing findings with evidence', () => {
    const ms = history(60);
    const details = new Map<number, MatchDetail>();
    for (const m of ms.slice(0, 6)) {
      details.set(m.matchId, {
        matchId: m.matchId,
        parsed: true,
        patch: null,
        radiantWin: true,
        duration: m.duration,
        startTime: m.startTime,
        gameMode: 22,
        lobbyType: 7,
        radiantScore: null,
        direScore: null,
        radiantGoldAdv: null,
        players: [
          {
            slot: m.playerSlot,
            accountId: ACC,
            name: null,
            heroId: m.heroId,
            isRadiant: true,
            kills: 0,
            deaths: 0,
            assists: 0,
            gpm: null,
            xpm: null,
            lastHits: null,
            denies: null,
            heroDamage: null,
            towerDamage: null,
            heroHealing: null,
            netWorth: null,
            level: null,
            items: [],
            backpack: [],
            neutralItem: null,
            laneRole: null,
            position: null,
            rankTier: null,
            purchaseLog: null,
            abilityUpgrades: null,
            benchmarks: { last_hits_per_min: { raw: 3, pct: 0.2 }, hero_damage_per_min: { raw: 900, pct: 0.8 } },
          },
        ],
      });
    }
    const r = buildCoachReport(ms, details, ITEMS, name, 1_760_000_000 + 61 * 3600);
    expect(r.enough).toBe(true);
    const ids = r.findings.map((f) => f.id);
    expect(ids).toContain('heroes_strong');
    expect(ids).toContain('heroes_weak');
    expect(ids).toContain('deaths');
    expect(ids).toContain('bench_last_hits_per_min');
    expect(ids).toContain('bench_hero_damage_per_min');
    expect(ids).toContain('timing:1:bfury');
    const strong = r.findings.find((f) => f.id === 'heroes_strong')!;
    expect(strong.evidence[0]).toMatch(/^Anti-Mage: 24\/30/);
    expect(r.findings[0].kind).toBe('weakness');
    expect(r.recommendations.length).toBeGreaterThan(2);
    for (const f of r.findings) expect(f.sample).toBeGreaterThan(0);
  });
});

describe('analytics: storage and import', () => {
  let db: AppDb;
  beforeAll(() => {
    db = openTempDb();
    ingestBundle(db, loadSeed(), 'seed');
  });

  it('keeps detail-derived fields when the match list is re-imported', () => {
    expect(repo.upsertMatches(db, history(5), 100)).toBe(5);
    const d = normalizeMatchDetail({ match_id: 2, radiant_win: true, duration: 2400, players: [{ player_slot: 1, hero_id: 1, account_id: ACC, position_est: 1, lane_role: 1 }] })!;
    repo.saveDetail(db, d, 101);
    expect(repo.getMatch(db, ACC, 2)!.position).toBe(1);
    expect(repo.upsertMatches(db, history(6), 102)).toBe(1);
    const again = repo.getMatch(db, ACC, 2)!;
    expect(again.position).toBe(1);
    expect(again.hasDetails).toBe(true);
    expect(repo.countMatches(db, ACC)).toEqual({ total: 6, detailed: 1 });
    expect(repo.matchesWithoutDetails(db, ACC, 10)).not.toContain(2);
    const page = repo.listMatches(db, ACC, { heroId: 26, won: null, limit: 2, offset: 0 });
    expect(page.total).toBe(3);
    expect(page.rows[0].startTime).toBeGreaterThan(page.rows[1].startTime);
    expect(repo.itemRefs(db).get(I.BKB)!.key).toBe('black_king_bar');
    repo.clearAccount(db, ACC);
    expect(repo.countMatches(db, ACC).total).toBe(0);
    expect(repo.getDetail(db, 2)).toBeNull();
  });

  function memoryStore(): MatchStore & { rows: Map<number, PlayerMatch>; details: number[] } {
    const rows = new Map<number, PlayerMatch>();
    const details: number[] = [];
    return {
      rows,
      details,
      lastStartTime: () => (rows.size ? Math.max(...[...rows.values()].map((m) => m.startTime)) : null),
      upsertMatches: (list) => list.filter((m) => !rows.has(m.matchId) && rows.set(m.matchId, m)).length,
      saveProfile: () => undefined,
      matchesWithoutDetails: (_a, limit) => [...rows.keys()].filter((id) => !details.includes(id)).slice(0, limit),
      saveDetail: (d) => void details.push(d.matchId),
    };
  }

  it('imports the full history first, then only recent days; stops details on the rate limit', async () => {
    const urls: string[] = [];
    let detailCalls = 0;
    const get: HttpGet = async (url) => {
      urls.push(url);
      if (/\/players\/\d+$/.test(url)) return { status: 200, json: { profile: { personaname: 'me' }, rank_tier: 75 }, remainingMinute: null, remainingDay: null };
      if (url.includes('/matches?')) return { status: 200, json: [rawRow({ match_id: 1 }), rawRow({ match_id: 2 })], remainingMinute: null, remainingDay: null };
      detailCalls += 1;
      if (detailCalls > 1) return { status: 429, json: null, remainingMinute: 0, remainingDay: null };
      return { status: 200, json: { match_id: Number(url.split('/').pop()), players: [] }, remainingMinute: null, remainingDay: null };
    };
    const store = memoryStore();
    const now = () => 1_760_000_000 + 3 * 3600 + 86400;
    const r1 = await syncPlayerMatches({ get, base: 'x://od', accountId: ACC, store, detailLimit: 5, delayMs: 0, now });
    expect(r1.added).toBe(2);
    expect(r1.details).toBe(1);
    expect(r1.warning).toMatch(/Лимит/);
    expect(new URL(urls[1]).searchParams.has('date')).toBe(false);
    detailCalls = -10;
    const r2 = await syncPlayerMatches({ get, base: 'x://od', accountId: ACC, store, detailLimit: 5, delayMs: 0, now });
    expect(r2.added).toBe(0);
    const second = urls.filter((u) => u.includes('/matches?'))[1];
    expect(new URL(second).searchParams.get('date')).toBe('3');
  });

  it('explains a private match history and unknown accounts', async () => {
    const empty: HttpGet = async (url) =>
      /\/players\/\d+$/.test(url) ? { status: 200, json: { profile: { personaname: 'x' } }, remainingMinute: null, remainingDay: null } : { status: 200, json: [], remainingMinute: null, remainingDay: null };
    const r = await syncPlayerMatches({ get: empty, base: 'x://od', accountId: 5, store: memoryStore(), detailLimit: 5, delayMs: 0 });
    expect(r.warning).toBe(PRIVATE_HISTORY_HINT);
    const unknown: HttpGet = async () => ({ status: 200, json: { profile: null }, remainingMinute: null, remainingDay: null });
    await expect(syncPlayerMatches({ get: unknown, base: 'x://od', accountId: 5, store: memoryStore(), detailLimit: 5, delayMs: 0 })).rejects.toThrow(/не найден/);
  });
});
