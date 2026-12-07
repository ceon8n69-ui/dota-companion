import { describe, expect, it } from 'vitest';
import { normalizeGsi } from '../../core/game-bridge/gsi';
import type { GsiPayload, LiveState } from '../../core/game-bridge/types';
import { LiveCoach, MIN_GAP_MS, nextOccurrence, TIP_CATEGORIES, type CoachContext, type CoachSettings } from '../../core/live-coach/engine';
import { MAP_TIMERS } from '../../core/live-coach/timers';

const ALL_ON: CoachSettings = { enabled: true, buybackFromMinute: 25, categories: Object.fromEntries(TIP_CATEGORIES.map((c) => [c, true])) as CoachSettings['categories'] };
const ONLY = (...cats: Array<keyof CoachSettings['categories']>): CoachSettings => ({
  ...ALL_ON,
  categories: Object.fromEntries(TIP_CATEGORIES.map((c) => [c, cats.includes(c)])) as CoachSettings['categories'],
});
const CTX: CoachContext = { heroName: 'Anti-Mage', nextItem: null, gpmPercentile: null, habits: { deathsInWins: null, itemTiming: null } };

function state(o: { clock?: number; gold?: number; level?: number; spent?: number | null; alive?: boolean; deaths?: number; items?: string[]; tp?: boolean; buyback?: number; gpm?: number; match?: string; paused?: boolean; phase?: LiveState['phase'] } = {}): LiveState {
  return {
    receivedAt: 0,
    matchId: o.match ?? '1',
    phase: o.phase ?? 'in_progress',
    clock: o.clock ?? 300,
    paused: !!o.paused,
    team: 'radiant',
    hero: { id: 1, npcName: 'npc_dota_hero_antimage', level: o.level ?? 5, alive: o.alive ?? true, respawnSeconds: 0, healthPercent: 100, manaPercent: 100, buybackCost: o.buyback ?? 800, buybackCooldown: 0 },
    player: { kills: 0, deaths: o.deaths ?? 0, assists: 0, lastHits: 0, denies: 0, gold: o.gold ?? 100, gpm: o.gpm ?? 400, xpm: 400 },
    items: { inventory: o.items ?? [], backpack: [], stash: [], neutral: null, teleport: o.tp === false ? null : 'tpscroll' },
    abilities: [],
    spentSkillPoints: o.spent === undefined ? (o.level ?? 5) : o.spent,
  };
}

/** Feeds the same state every second for `seconds` and returns the tips that came out. */
function run(coach: LiveCoach, s: (t: number) => LiveState, seconds: number, ctx = CTX, settings = ALL_ON, start = 0) {
  const tips: Array<{ id: string; t: number; text: string }> = [];
  for (let t = 0; t <= seconds; t++) {
    const tip = coach.evaluate(s(t), ctx, settings, start + t * 1000);
    if (tip) tips.push({ id: tip.id, t, text: tip.text });
  }
  return tips;
}

describe('live coach', () => {
  it('stays silent when disabled, paused, in menus or without a hero', () => {
    const c = new LiveCoach();
    expect(run(c, () => state({ gold: 9000, tp: false }), 60, CTX, { ...ALL_ON, enabled: false })).toEqual([]);
    expect(run(new LiveCoach(), () => state({ gold: 9000, tp: false, paused: true }), 60)).toEqual([]);
    expect(run(new LiveCoach(), () => state({ gold: 9000, phase: 'hero_selection' }), 60)).toEqual([]);
  });

  it('reminds about an unspent skill point after 15 s, then waits 90 s before repeating', () => {
    const tips = run(new LiveCoach(), () => state({ level: 6, spent: 5 }), 200, CTX, ONLY('skills'));
    expect(tips.map((t) => t.t)).toEqual([15, 105, 195]);
    expect(tips[0].text).toBe('Есть невложенное очко навыка');
    expect(run(new LiveCoach(), () => state({ level: 6, spent: 6 }), 60, CTX, ONLY('skills'))).toEqual([]);
    // Unknown talents/attributes or late levels: no guessing.
    expect(run(new LiveCoach(), () => state({ level: 6, spent: null }), 60, CTX, ONLY('skills'))).toEqual([]);
    expect(run(new LiveCoach(), () => state({ level: 18, spent: 10 }), 60, CTX, ONLY('skills'))).toEqual([]);
  });

  it('says when the next build item is affordable and not owned', () => {
    const ctx = { ...CTX, nextItem: { key: 'bfury', name: 'Battle Fury', cost: 3900 } };
    const tips = run(new LiveCoach(), (t) => state({ gold: t < 10 ? 3000 : 4000 }), 30, ctx, ONLY('items'));
    expect(tips).toEqual([{ id: 'buy:bfury', t: 18, text: 'Хватает на Battle Fury (3900 золота)' }]);
    expect(run(new LiveCoach(), () => state({ gold: 4000, items: ['bfury'] }), 30, ctx, ONLY('items'))).toEqual([]);
  });

  it('warns about missing teleport and buyback gold only when they apply', () => {
    expect(run(new LiveCoach(), () => state({ clock: 200, tp: false }), 30, CTX, ONLY('items'))[0]).toMatchObject({ id: 'tp', t: 20 });
    expect(run(new LiveCoach(), () => state({ clock: 100, tp: false }), 30, CTX, ONLY('items'))).toEqual([]);
    const bb = run(new LiveCoach(), () => state({ clock: 26 * 60, gold: 500, buyback: 1800 }), 30, CTX, ONLY('buyback'));
    expect(bb[0]).toMatchObject({ id: 'buyback', text: 'Не хватает на выкуп: нужно 1800, у вас 500' });
    expect(run(new LiveCoach(), () => state({ clock: 20 * 60, gold: 500, buyback: 1800 }), 30, CTX, ONLY('buyback'))).toEqual([]);
  });

  it('announces rune timers before they spawn, once per spawn', () => {
    const coach = new LiveCoach();
    const tips = run(coach, (t) => state({ clock: 220 + t }), 30, CTX, ONLY('timers'));
    expect(tips).toEqual([{ id: 'timer:bounty:240', t: 0, text: 'Руны богатства через 20 с' }, { id: 'timer:water:240', t: 7, text: 'Руны воды через 13 с' }]);
    expect(run(new LiveCoach(), (t) => state({ clock: 340 + t }), 10, CTX, ONLY('timers'))).toEqual([{ id: 'timer:power:360', t: 5, text: 'Руна силы через 15 с' }]);
  });

  it('keeps at least the minimum gap between tips and picks the most important one', () => {
    const ctx = { ...CTX, nextItem: { key: 'bfury', name: 'Battle Fury', cost: 3900 } };
    const tips = run(new LiveCoach(), () => state({ clock: 600, gold: 5000, tp: false, level: 7, spent: 6 }), 60, ctx);
    for (let i = 1; i < tips.length; i++) expect((tips[i].t - tips[i - 1].t) * 1000).toBeGreaterThanOrEqual(MIN_GAP_MS);
    expect(tips[0].id).toBe('buy:bfury'); // purchase (80) beats skills (70) and teleport (60)
    expect(new Set(tips.map((t) => t.id))).toEqual(new Set(['buy:bfury', 'skills', 'tp', 'gold']));
  });

  it('uses personal habits once per match and resets for the next match', () => {
    const ctx = { ...CTX, habits: { deathsInWins: 4.2, itemTiming: { key: 'bfury', name: 'Battle Fury', minute: 14 } } };
    const coach = new LiveCoach();
    const a = run(coach, () => state({ clock: 15 * 60, deaths: 5 }), 60, ctx, ONLY('habits'));
    expect(a.map((t) => t.id)).toEqual(['deaths', 'timing']);
    expect(a[0].text).toBe('Уже 5 смертей, а в ваших победах на этом герое в среднем 4.2 за всю игру');
    expect(a[1].text).toBe('В победах Battle Fury у вас готов к 14-й минуте, сейчас 15-я');
    const b = run(coach, () => state({ clock: 15 * 60, deaths: 5, match: '2' }), 10, ctx, ONLY('habits'), 100_000);
    expect(b.map((t) => t.id)).toEqual(['deaths', 'timing']); // a new match starts fresh
  });

  it('compares GPM with other players on the hero after 10 minutes', () => {
    const ctx = { ...CTX, gpmPercentile: (g: number) => (g < 450 ? 0.1 : 0.6) };
    expect(run(new LiveCoach(), () => state({ clock: 700, gpm: 380 }), 5, ctx, ONLY('economy'))[0].text).toBe('GPM 380 — ниже, чем у 90% игроков на Anti-Mage');
    expect(run(new LiveCoach(), () => state({ clock: 500, gpm: 380 }), 5, ctx, ONLY('economy'))).toEqual([]);
  });

  it('computes timer occurrences', () => {
    const bounty = MAP_TIMERS.find((t) => t.id === 'bounty')!;
    expect(nextOccurrence(bounty, 0)).toBe(240);
    expect(nextOccurrence(bounty, 241)).toBe(480);
    const water = MAP_TIMERS.find((t) => t.id === 'water')!;
    expect(nextOccurrence(water, 241)).toBeNull();
    const night = MAP_TIMERS.find((t) => t.id === 'night')!;
    expect(nextOccurrence(night, 301)).toBe(900);
  });
});

describe('GSI: spent skill points', () => {
  const base: GsiPayload = {
    map: { game_state: 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS', clock_time: 600 },
    hero: { id: 1, name: 'npc_dota_hero_antimage', level: 12, attributes_level: 1, talent_1: true, talent_2: false },
    abilities: {
      ability0: { name: 'antimage_mana_break', level: 4 },
      ability1: { name: 'antimage_blink', level: 4 },
      ability2: { name: 'antimage_counterspell', level: 1 },
      ability3: { name: 'antimage_mana_void', level: 1 },
    },
  };
  it('counts abilities, talents and attribute bonus', () => {
    expect(normalizeGsi(base, new Map()).spentSkillPoints).toBe(12);
  });
  it('is unknown when the game does not send attributes', () => {
    expect(normalizeGsi({ ...base, hero: { ...base.hero, attributes_level: undefined } }, new Map()).spentSkillPoints).toBeNull();
  });
});
