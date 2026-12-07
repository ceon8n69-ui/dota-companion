/**
 * In-game coach: short tips while a match is running, built only from the player's own
 * Game State Integration data, the game clock and the player's own match history.
 * Never uses information about opponents that the game does not show the player.
 */
import type { LiveState } from '../game-bridge/types';
import { MAP_TIMERS, type MapTimer } from './timers';

export const TIP_CATEGORIES = ['items', 'skills', 'buyback', 'economy', 'timers', 'stack', 'daynight', 'habits'] as const;
export type TipCategory = (typeof TIP_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<TipCategory, string> = {
  items: 'Покупки: следующий предмет из сборки, свиток телепорта',
  skills: 'Невложенное очко навыка',
  buyback: 'Золото на выкуп',
  economy: 'Лишнее золото и фарм ниже среднего на герое',
  timers: 'Руны: богатства, силы, воды',
  stack: 'Время стака лесных лагерей',
  daynight: 'Смена дня и ночи',
  habits: 'Ваши привычки из истории матчей',
};

export interface CoachTip {
  id: string;
  category: TipCategory;
  text: string;
  /** Shorter phrase for voice output. */
  speech: string;
  priority: number;
  at: number;
}

export interface CoachSettings {
  enabled: boolean;
  categories: Record<TipCategory, boolean>;
  buybackFromMinute: number;
}

export interface CoachContext {
  heroName: string;
  /** First recommended item the player does not own yet (Build Assistant). */
  nextItem: { key: string; name: string; cost: number } | null;
  /** Share of players on this hero with a lower GPM (OpenDota benchmarks), when known. */
  gpmPercentile: ((gpm: number) => number | null) | null;
  habits: {
    /** Average deaths per game in the player's won matches on this hero. */
    deathsInWins: number | null;
    /** Key item and the median minute it was bought in won matches. */
    itemTiming: { key: string; name: string; minute: number } | null;
  };
}

type Candidate = CoachTip & { silenceMs: number };

/** Minimum pause between two tips, so the overlay never stacks messages. */
export const MIN_GAP_MS = 7000;
const FOREVER = Number.MAX_SAFE_INTEGER;

export class LiveCoach {
  private matchId: string | null = null;
  private lastTipAt = -Infinity;
  private silentUntil = new Map<string, number>();
  private since = new Map<string, number>();

  constructor(private readonly timers: MapTimer[] = MAP_TIMERS) {}

  reset(): void {
    this.matchId = null;
    this.lastTipAt = -Infinity;
    this.silentUntil.clear();
    this.since.clear();
  }

  /** Returns at most one tip per call; conditions that still hold are offered again later. */
  evaluate(s: LiveState, ctx: CoachContext, settings: CoachSettings, now: number): CoachTip | null {
    if (s.matchId !== this.matchId) {
      this.reset();
      this.matchId = s.matchId;
    }
    if (!settings.enabled || s.paused || !s.hero || s.clock === null) return null;
    if (s.phase !== 'in_progress' && s.phase !== 'pre_game') return null;
    const all = this.collect(s, ctx, settings, now);
    if (now - this.lastTipAt < MIN_GAP_MS) return null;
    const best = all
      .filter((t) => settings.categories[t.category] && (this.silentUntil.get(t.id) ?? 0) <= now)
      .sort((a, b) => b.priority - a.priority)[0];
    if (!best) return null;
    this.lastTipAt = now;
    this.silentUntil.set(best.id, best.silenceMs === Infinity ? FOREVER : now + best.silenceMs);
    const { silenceMs: _s, ...tip } = best;
    return tip;
  }

  /** True once `cond` has held continuously for `ms`. */
  private held(id: string, cond: boolean, ms: number, now: number): boolean {
    if (!cond) {
      this.since.delete(id);
      return false;
    }
    if (!this.since.has(id)) this.since.set(id, now);
    return now - this.since.get(id)! >= ms;
  }

  private collect(s: LiveState, ctx: CoachContext, settings: CoachSettings, now: number): Candidate[] {
    const out: Candidate[] = [];
    const add = (id: string, category: TipCategory, text: string, speech: string, priority: number, silenceMs: number) =>
      out.push({ id, category, text, speech, priority, at: now, silenceMs });
    const clock = s.clock!;
    const hero = s.hero!;
    const p = s.player;
    const owned = new Set([...s.items.inventory, ...s.items.backpack, ...s.items.stash]);

    // Map timers: announced shortly before the event, once per occurrence.
    for (const t of this.timers) {
      const at = nextOccurrence(t, clock);
      if (at === null) continue;
      const left = at - clock;
      if (left <= t.lead && left > t.lead - 8) add(`timer:${t.id}:${at}`, t.category, `${t.label} через ${Math.round(left)} с`, `${t.speech} через ${Math.round(left)} секунд`, 90, Infinity);
    }
    if (s.phase !== 'in_progress' || !p) return out;

    // Skill points: every level from 1 to 16 grants one point; later levels differ between patches, so they are not checked.
    if (s.spentSkillPoints !== null && hero.level <= 16) {
      if (this.held('skills', hero.level > s.spentSkillPoints && hero.alive, 15_000, now)) add('skills', 'skills', 'Есть невложенное очко навыка', 'Вложите очко навыка', 70, 90_000);
    }

    // Next item from the build is affordable.
    const next = ctx.nextItem;
    if (next && !owned.has(next.key)) {
      if (this.held(`buy:${next.key}`, p.gold >= next.cost && hero.alive, 8_000, now))
        add(`buy:${next.key}`, 'items', `Хватает на ${next.name} (${next.cost} золота)`, `Хватает на ${next.name}`, 80, 150_000);
    }

    // No teleport scroll once the laning stage has started.
    if (this.held('tp', clock >= 180 && hero.alive && !s.items.teleport, 20_000, now)) add('tp', 'items', 'Нет свитка телепорта', 'Купите свиток телепорта', 60, 240_000);

    // Buyback gold in the late game.
    if (hero.buybackCost !== null && clock >= settings.buybackFromMinute * 60 && hero.buybackCooldown <= 0) {
      if (this.held('buyback', p.gold < hero.buybackCost && hero.alive, 20_000, now))
        add('buyback', 'buyback', `Не хватает на выкуп: нужно ${hero.buybackCost}, у вас ${p.gold}`, 'Не хватает золота на выкуп', 75, 240_000);
    }

    // Gold sitting unused.
    if (this.held('gold', p.gold >= 3000 && hero.alive, 40_000, now)) add('gold', 'economy', `${p.gold} золота без дела — потратьте`, 'Много золота, потратьте', 50, 180_000);

    // Farm behind other players on this hero.
    if (ctx.gpmPercentile && clock >= 600 && p.gpm > 0) {
      const pct = ctx.gpmPercentile(p.gpm);
      if (pct !== null && pct < 0.25)
        add('gpm', 'economy', `GPM ${p.gpm} — ниже, чем у ${Math.round((1 - pct) * 100)}% игроков на ${ctx.heroName}`, 'Фарм ниже среднего на этом герое', 40, 300_000);
    }

    // Personal habits from the match history.
    const deaths = ctx.habits.deathsInWins;
    if (deaths !== null && clock < 30 * 60 && p.deaths >= Math.max(3, Math.ceil(deaths)))
      add('deaths', 'habits', `Уже ${p.deaths} смертей, а в ваших победах на этом герое в среднем ${deaths.toFixed(1)} за всю игру`, 'Много смертей, играйте осторожнее', 65, Infinity);
    const timing = ctx.habits.itemTiming;
    if (timing && !owned.has(timing.key) && clock >= timing.minute * 60)
      add('timing', 'habits', `В победах ${timing.name} у вас готов к ${Math.round(timing.minute)}-й минуте, сейчас ${Math.floor(clock / 60)}-я`, `Отстаёте от своего тайминга ${timing.name}`, 55, Infinity);

    return out;
  }
}

/** Next scheduled time (seconds on the game clock) at or after `clock`, or null if there is none. */
export function nextOccurrence(t: MapTimer, clock: number): number | null {
  if (t.times) return t.times.find((x) => x >= clock) ?? null;
  if (clock <= t.first) return t.first;
  const at = t.first + Math.ceil((clock - t.first) / t.every!) * t.every!;
  return t.until !== undefined && at > t.until ? null : at;
}
