/**
 * Runs the in-game coach on every Game State Integration packet and sends tips to the overlay.
 * The context (next build item, GPM benchmarks, personal habits) is prepared once per hero.
 */
import { aggregate } from '../core/analytics-engine/stats';
import type { CoachContext, CoachSettings, CoachTip } from '../core/live-coach/engine';
import { LiveCoach } from '../core/live-coach/engine';
import { ownedItems, percentileOf } from '../core/game-bridge/gsi';
import type { LiveState } from '../core/game-bridge/types';
import type { AppDb } from '../database/client';
import * as matchesRepo from '../database/repositories/matches';
import { getSettings, updateSettings } from '../database/repositories/settings';
import { currentAccountId } from './analytics-service';
import { benchmarks, recommend } from './build-service';
import { sendToAll } from './ipc/events';
import { draftContext } from './live-service';
import { logger } from './logger';

const coach = new LiveCoach();
let ctx: CoachContext | null = null;
let ctxHero: number | null = null;
let ctxLoading: Promise<void> | null = null;
let recommendation: Awaited<ReturnType<typeof recommend>> | null = null;
let itemCosts = new Map<string, { name: string; cost: number }>();
let lastTip: CoachTip | null = null;

function coachSettings(db: AppDb): CoachSettings {
  const c = getSettings(db).coach;
  return { enabled: c.enabled, categories: c.categories, buybackFromMinute: c.buybackFromMinute };
}

/** Personal numbers from the imported match history for this hero. */
export function heroHabits(db: AppDb, heroId: number): CoachContext['habits'] {
  const account = currentAccountId(db);
  if (account === null) return { deathsInWins: null, itemTiming: null };
  const ms = matchesRepo.allMatches(db, account).filter((m) => m.heroId === heroId);
  const wins = ms.filter((m) => m.won);
  const deathsInWins = wins.length >= 5 ? aggregate(wins).deaths : null;
  // Key item: the costliest item bought in at least 60% of parsed wins, with its median minute.
  const parsedWins = wins.filter((m) => m.purchase && m.purchaseTime);
  let itemTiming: CoachContext['habits']['itemTiming'] = null;
  if (parsedWins.length >= 5) {
    const items = matchesRepo.itemRefs(db);
    const byKey = new Map([...items.values()].map((i) => [i.key, i]));
    const counts = new Map<string, number[]>();
    for (const m of parsedWins)
      for (const [k, c] of Object.entries(m.purchase!)) if (c && m.purchaseTime![k] !== undefined) counts.set(k, [...(counts.get(k) ?? []), m.purchaseTime![k] / c / 60]);
    const key = [...counts.entries()]
      .filter(([k, t]) => (byKey.get(k)?.cost ?? 0) >= 2000 && t.length >= parsedWins.length * 0.6)
      .sort((a, b) => (byKey.get(b[0])?.cost ?? 0) - (byKey.get(a[0])?.cost ?? 0))[0];
    if (key) {
      const t = [...key[1]].sort((a, b) => a - b);
      itemTiming = { key: key[0], name: byKey.get(key[0])!.name, minute: t[t.length >> 1] };
    }
  }
  return { deathsInWins, itemTiming };
}

async function prepare(db: AppDb, heroId: number): Promise<void> {
  const hero = db.$client.prepare(`SELECT localized_name AS name FROM heroes WHERE id = ?`).get(heroId) as { name: string } | undefined;
  itemCosts = new Map(
    (db.$client.prepare(`SELECT key, name, cost FROM items WHERE cost IS NOT NULL`).all() as Array<{ key: string; name: string; cost: number }>).map((i) => [
      i.key,
      { name: i.name, cost: i.cost },
    ]),
  );
  const dc = draftContext();
  const [rec, bench] = await Promise.all([
    recommend(db, { heroId, enemies: dc.enemies, position: dc.myPosition }).catch((e) => (logger.warn('Coach: no build', e), null)),
    benchmarks(db, heroId).catch(() => null),
  ]);
  recommendation = rec;
  const gpm = bench?.metrics.gold_per_min;
  ctx = {
    heroName: hero?.name ?? 'этом герое',
    nextItem: null,
    gpmPercentile: gpm?.length ? (v: number) => percentileOf(v, gpm) : null,
    habits: heroHabits(db, heroId),
  };
  logger.info(`Coach ready for hero ${heroId}`, { build: !!rec, benchmarks: !!gpm?.length, habits: ctx.habits });
}

function nextItem(s: LiveState): CoachContext['nextItem'] {
  if (!recommendation) return null;
  const owned = ownedItems(s);
  const pick = recommendation.priority.find((p) => p.phase !== 'start' && !owned.has(p.key));
  const info = pick ? itemCosts.get(pick.key) : null;
  return pick && info ? { key: pick.key, name: info.name, cost: info.cost } : null;
}

export function onLiveState(db: AppDb, s: LiveState): void {
  const heroId = s.hero?.id ?? null;
  if (heroId && heroId !== ctxHero) {
    ctxHero = heroId;
    ctx = null;
    ctxLoading = prepare(db, heroId).finally(() => (ctxLoading = null));
  }
  if (!ctx || ctxLoading) return;
  const tip = coach.evaluate(s, { ...ctx, nextItem: nextItem(s) }, coachSettings(db), Date.now());
  if (tip) {
    lastTip = tip;
    sendToAll('coach.tip', tip);
  }
}

export function toggleCoach(db: AppDb): boolean {
  const c = getSettings(db).coach;
  sendToAll('settings.changed', updateSettings(db, { coach: { ...c, enabled: !c.enabled } }));
  return !c.enabled;
}

export const lastCoachTip = () => lastTip;

/** Sample tip for the settings screen, so the player can check the card and the voice. */
export function testTip(): CoachTip {
  const tip: CoachTip = { id: `test:${Date.now()}`, category: 'items', text: 'Пример подсказки: хватает на Black King Bar (4050 золота)', speech: 'Хватает на Black King Bar', priority: 0, at: Date.now() };
  sendToAll('coach.tip', tip);
  return tip;
}
