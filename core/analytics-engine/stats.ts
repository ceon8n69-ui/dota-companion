import type {
  Aggregate,
  AnalyticsSummary,
  BuildPattern,
  CompareRow,
  GroupStat,
  ItemEffect,
  ItemRef,
  MatchupStat,
  PlayerMatch,
  StatsFilter,
  TrendPoint,
} from './types';

/** Lobby types counted as ranked matchmaking (7 = ranked). */
const RANKED_LOBBY = 7;
const SHRINK_K = 10;

export const LANE_LABELS: Record<number, string> = { 1: 'Лёгкая линия', 2: 'Центр', 3: 'Сложная линия', 4: 'Лес' };
export const POSITION_LABELS: Record<number, string> = { 1: 'Керри (1)', 2: 'Мид (2)', 3: 'Оффлейн (3)', 4: 'Поддержка (4)', 5: 'Полная поддержка (5)' };

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const decided = (ms: PlayerMatch[]) => ms.filter((m) => m.won !== null);

export function filterMatches(matches: PlayerMatch[], f: StatsFilter, now = Math.floor(Date.now() / 1000)): PlayerMatch[] {
  return matches.filter(
    (m) =>
      (!f.heroId || m.heroId === f.heroId) &&
      (!f.laneRole || m.laneRole === f.laneRole) &&
      (!f.days || m.startTime >= now - f.days * 86400) &&
      (!f.rankedOnly || m.lobbyType === RANKED_LOBBY),
  );
}

export function aggregate(ms: PlayerMatch[]): Aggregate {
  const d = decided(ms);
  const wins = d.filter((m) => m.won).length;
  const eco = ms.filter((m) => m.gpm !== null && m.duration > 0);
  const deaths = ms.reduce((a, m) => a + m.deaths, 0);
  const perMin = (sel: (m: PlayerMatch) => number | null) => {
    const xs = ms.filter((m) => sel(m) !== null && m.duration > 0).map((m) => (sel(m)! * 60) / m.duration);
    return avg(xs);
  };
  return {
    matches: ms.length,
    wins,
    winrate: d.length ? wins / d.length : null,
    kda: ms.length ? ms.reduce((a, m) => a + m.kills + m.assists, 0) / Math.max(1, deaths) : null,
    kills: avg(ms.map((m) => m.kills)),
    deaths: avg(ms.map((m) => m.deaths)),
    assists: avg(ms.map((m) => m.assists)),
    gpm: avg(eco.map((m) => m.gpm!)),
    xpm: avg(ms.filter((m) => m.xpm !== null).map((m) => m.xpm!)),
    lastHitsPerMin: perMin((m) => m.lastHits),
    heroDamagePerMin: perMin((m) => m.heroDamage),
    durationMin: avg(ms.filter((m) => m.duration > 0).map((m) => m.duration / 60)),
    withEconomy: eco.length,
  };
}

function groupBy(ms: PlayerMatch[], key: (m: PlayerMatch) => number | null): GroupStat[] {
  const map = new Map<number, PlayerMatch[]>();
  for (const m of ms) {
    const k = key(m);
    if (k === null) continue;
    let list = map.get(k);
    if (!list) map.set(k, (list = []));
    list.push(m);
  }
  return [...map.entries()].map(([k, list]) => ({ key: k, ...aggregate(list) })).sort((a, b) => b.matches - a.matches);
}

/** Win rate pulled towards `base` so that 2–1 records don't top the list. */
export const shrink = (wins: number, n: number, base: number, k = SHRINK_K) => (wins + k * base) / (n + k);

function matchups(ms: PlayerMatch[], side: 'enemies' | 'allies', minGames: number, top: number) {
  const d = decided(ms);
  const base = d.length ? d.filter((m) => m.won).length / d.length : 0.5;
  const map = new Map<number, { n: number; w: number }>();
  for (const m of d) {
    for (const h of new Set(m[side])) {
      const s = map.get(h) ?? { n: 0, w: 0 };
      s.n += 1;
      if (m.won) s.w += 1;
      map.set(h, s);
    }
  }
  const rows: MatchupStat[] = [...map.entries()]
    .filter(([, s]) => s.n >= minGames)
    .map(([heroId, s]) => {
      const adjusted = shrink(s.w, s.n, base);
      return { heroId, matches: s.n, wins: s.w, winrate: s.w / s.n, adjusted, delta: adjusted - base };
    });
  const best = rows.filter((r) => r.delta > 0).sort((a, b) => b.delta - a.delta).slice(0, top);
  const worst = rows.filter((r) => r.delta < 0).sort((a, b) => a.delta - b.delta).slice(0, top);
  return { best, worst };
}

function laneOf(m: PlayerMatch): number | null {
  return m.laneRole !== null && m.laneRole >= 1 && m.laneRole <= 4 ? m.laneRole : null;
}

/** Item key → average first purchase second from purchase sums/counts (parsed matches). */
function firstPurchaseSecond(m: PlayerMatch, key: string): number | null {
  const t = m.purchaseTime?.[key];
  const c = m.purchase?.[key];
  if (t === undefined || !c) return null;
  return t / c;
}

export function itemEffects(ms: PlayerMatch[], items: Map<number, ItemRef>, minGames = 3): ItemEffect[] {
  const d = decided(ms);
  // Compare within the same hero: "without" is the hero's matches that ended without the item.
  const byHero = new Map<number, PlayerMatch[]>();
  for (const m of d) byHero.set(m.heroId, [...(byHero.get(m.heroId) ?? []), m]);
  const acc = new Map<number, { n: number; w: number; nWithout: number; wWithout: number; times: number[] }>();
  for (const list of byHero.values()) {
    const present = new Set(list.flatMap((m) => m.items));
    for (const id of present) {
      const s = acc.get(id) ?? { n: 0, w: 0, nWithout: 0, wWithout: 0, times: [] };
      const ref = items.get(id);
      for (const m of list) {
        if (m.items.includes(id)) {
          s.n += 1;
          if (m.won) s.w += 1;
          const t = ref ? firstPurchaseSecond(m, ref.key) : null;
          if (t !== null) s.times.push(t);
        } else {
          s.nWithout += 1;
          if (m.won) s.wWithout += 1;
        }
      }
      acc.set(id, s);
    }
  }
  return [...acc.entries()]
    .filter(([id, s]) => s.n >= minGames && (items.get(id)?.cost ?? 0) >= 1000)
    .map(([id, s]) => {
      const ref = items.get(id)!;
      return {
        itemId: id,
        key: ref.key,
        name: ref.name,
        matches: s.n,
        winrate: s.w / s.n,
        winrateWithout: s.nWithout >= minGames ? s.wWithout / s.nWithout : null,
        avgMinute: s.times.length ? avg(s.times)! / 60 : null,
        timedMatches: s.times.length,
      };
    })
    .sort((a, b) => b.matches - a.matches);
}

/** Signature build = the three most expensive finished items, grouped per hero. */
export function buildPatterns(ms: PlayerMatch[], items: Map<number, ItemRef>, minGames = 2): BuildPattern[] {
  const map = new Map<string, BuildPattern>();
  for (const m of decided(ms)) {
    const core = m.items
      .map((id) => items.get(id))
      .filter((r): r is ItemRef => !!r && (r.cost ?? 0) >= 1500)
      .sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || a.id - b.id)
      .slice(0, 3)
      .map((r) => r.id)
      .sort((a, b) => a - b);
    if (core.length < 2) continue;
    const k = `${m.heroId}:${core.join(',')}`;
    const p = map.get(k) ?? { heroId: m.heroId, items: core, matches: 0, wins: 0, winrate: 0, lastPlayed: 0 };
    p.matches += 1;
    if (m.won) p.wins += 1;
    p.lastPlayed = Math.max(p.lastPlayed, m.startTime);
    map.set(k, p);
  }
  return [...map.values()]
    .filter((p) => p.matches >= minGames)
    .map((p) => ({ ...p, winrate: p.wins / p.matches }))
    .sort((a, b) => b.matches - a.matches || b.winrate - a.winrate);
}

export function trend(ms: PlayerMatch[], window = 20, maxPoints = 12): TrendPoint[] {
  const sorted = [...decided(ms)].sort((a, b) => a.startTime - b.startTime);
  const points: TrendPoint[] = [];
  for (let end = sorted.length; end > 0 && points.length < maxPoints; end -= window) {
    const chunk = sorted.slice(Math.max(0, end - window), end);
    if (chunk.length < Math.min(window, 10)) break;
    const a = aggregate(chunk);
    points.unshift({ from: chunk[0].startTime, to: chunk[chunk.length - 1].startTime, matches: chunk.length, winrate: a.winrate ?? 0, gpm: a.gpm, kda: a.kda });
  }
  return points;
}

const DURATION_BUCKETS = [
  { key: 0, label: 'До 30 мин', max: 30 * 60 },
  { key: 1, label: '30–45 мин', max: 45 * 60 },
  { key: 2, label: 'Дольше 45 мин', max: Infinity },
];

export function summarize(all: PlayerMatch[], filter: StatsFilter, items: Map<number, ItemRef>, now = Math.floor(Date.now() / 1000)): AnalyticsSummary {
  const ms = filterMatches(all, filter, now).sort((a, b) => b.startTime - a.startTime);
  const minGames = ms.length >= 200 ? 5 : 3;
  return {
    filter,
    total: aggregate(ms),
    recent: aggregate(ms.slice(0, 20)),
    byHero: groupBy(ms, (m) => m.heroId),
    byLane: groupBy(ms, laneOf).sort((a, b) => a.key - b.key),
    byPosition: groupBy(ms, (m) => m.position).sort((a, b) => a.key - b.key),
    byDuration: DURATION_BUCKETS.map((b, i) => {
      const lo = i ? DURATION_BUCKETS[i - 1].max : 0;
      return { label: b.label, key: b.key, ...aggregate(ms.filter((m) => m.duration >= lo && m.duration < b.max)) };
    }),
    byParty: [
      { key: 1, label: 'Соло', ...aggregate(ms.filter((m) => m.partySize === 1)) },
      { key: 2, label: 'В группе', ...aggregate(ms.filter((m) => (m.partySize ?? 0) > 1)) },
    ],
    trend: trend(ms),
    vsEnemies: matchups(ms, 'enemies', minGames, 8),
    withAllies: matchups(ms, 'allies', minGames, 8),
    items: itemEffects(ms, items, minGames),
    builds: buildPatterns(ms, items).slice(0, 30),
    firstMatchAt: ms.length ? ms[ms.length - 1].startTime : null,
    lastMatchAt: ms.length ? ms[0].startTime : null,
  };
}

const perMin = (v: number | null, m: PlayerMatch) => (v === null || !m.duration ? null : (v * 60) / m.duration);

export function compareMatches(a: PlayerMatch, b: PlayerMatch): CompareRow[] {
  const row = (key: string, label: string, x: number | null, y: number | null, higherIsBetter = true): CompareRow => ({
    key,
    label,
    a: x,
    b: y,
    diff: x === null || y === null ? null : y - x,
    higherIsBetter,
  });
  const kda = (m: PlayerMatch) => (m.kills + m.assists) / Math.max(1, m.deaths);
  return [
    row('duration', 'Длительность, мин', a.duration / 60, b.duration / 60),
    row('kills', 'Убийства', a.kills, b.kills),
    row('deaths', 'Смерти', a.deaths, b.deaths, false),
    row('assists', 'Помощь', a.assists, b.assists),
    row('kda', 'KDA', kda(a), kda(b)),
    row('gpm', 'GPM', a.gpm, b.gpm),
    row('xpm', 'XPM', a.xpm, b.xpm),
    row('lhpm', 'Добивания в минуту', perMin(a.lastHits, a), perMin(b.lastHits, b)),
    row('hdpm', 'Урон по героям в минуту', perMin(a.heroDamage, a), perMin(b.heroDamage, b)),
    row('tower', 'Урон по строениям', a.towerDamage, b.towerDamage),
    row('heal', 'Лечение', a.heroHealing, b.heroHealing),
    row('level', 'Уровень', a.level, b.level),
  ];
}
