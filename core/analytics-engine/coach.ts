/**
 * AI Coach: rule-based review of the player's own imported matches. Every finding carries
 * the numbers and match ids it is based on; rules that lack a sample are skipped and listed
 * in `limits` instead of being guessed.
 */
import { aggregate, shrink, summarize, LANE_LABELS } from './stats';
import type { CoachFinding, CoachReport, ItemRef, MatchDetail, PlayerMatch } from './types';

export const MIN_MATCHES = 20;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const f1 = (x: number) => x.toFixed(1);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const recentIds = (ms: PlayerMatch[], n = 5) => [...ms].sort((a, b) => b.startTime - a.startTime).slice(0, n).map((m) => m.matchId);

const BENCH_LABELS: Record<string, string> = {
  gold_per_min: 'золото в минуту',
  xp_per_min: 'опыт в минуту',
  last_hits_per_min: 'добивания в минуту',
  hero_damage_per_min: 'урон по героям',
  deaths_per_min: 'частота смертей',
  tower_damage: 'урон по строениям',
  kills_per_min: 'убийства в минуту',
};

const ADVICE: Record<string, string> = {
  deaths: 'Разберите 2–3 поражения с большим числом смертей: где вы стояли перед смертью и был ли у вас обзор. Варды и отступление при пропаже врагов с карты снижают смерти быстрее всего.',
  bench_gold_per_min: 'Фарм ниже, чем у других игроков на тех же героях: держите линию и лес в работе между драками и не оставляйте волны крипов без внимания.',
  bench_last_hits_per_min: 'Добивания отстают: потренируйте добивание в демо-режиме 5–10 минут перед игрой.',
  bench_xp_per_min: 'Опыт отстаёт: меньше простоев и смертей в начале игры, чаще забирайте волны и лагеря.',
  bench_hero_damage_per_min: 'Урон по героям низкий для ваших героев: чаще участвуйте в драках в моменты своих предметов и уровней.',
  bench_deaths_per_min: 'Вы умираете чаще, чем другие игроки на этих героях: позиционирование в драках — главный резерв.',
  bench_tower_damage: 'Урона по строениям мало: после выигранных драк переводите преимущество в башни.',
  heroes_weak: 'Сократите пул: в рейтинге играйте героев с лучшим результатом, слабых — в обычных играх.',
  timing: 'Ключевой предмет приходит позже в поражениях: проверьте порядок покупок и не тратьте золото на лишние ситуативные предметы до него.',
  trend_down: 'Результаты последних игр ниже обычного: сделайте паузу или сыграйте пару игр на любимых героях.',
  abandons: 'Покинутые игры снижают поведенческий рейтинг и считаются поражениями: заканчивайте матчи.',
  late_game: 'Долгие игры даются хуже: заранее планируйте предметы на поздние стадии и не отдавайте Рошана.',
  early_game: 'Короткие игры даются хуже: усиливайте начало игры — линия, руны, ранние драки.',
};

function myPlayer(d: MatchDetail, m: PlayerMatch) {
  return d.players.find((p) => p.slot === m.playerSlot) ?? null;
}

export function buildCoachReport(
  all: PlayerMatch[],
  details: Map<number, MatchDetail>,
  items: Map<number, ItemRef>,
  heroName: (id: number) => string,
  now = Math.floor(Date.now() / 1000),
): CoachReport {
  const ms = all.filter((m) => m.won !== null).sort((a, b) => b.startTime - a.startTime);
  const detailed = ms.filter((m) => details.has(m.matchId));
  const findings: CoachFinding[] = [];
  const limits: string[] = [];
  const report = (enough: boolean): CoachReport => ({
    generatedAt: now,
    matchesAnalyzed: ms.length,
    detailedMatches: detailed.length,
    enough,
    findings,
    recommendations: findings.filter((f) => f.kind === 'weakness').map((f) => ADVICE[f.id.split(':')[0]] ?? null).filter((x): x is string => !!x).filter((x, i, a) => a.indexOf(x) === i),
    limits,
  });

  if (ms.length < MIN_MATCHES) {
    limits.push(`Для отчёта нужно минимум ${MIN_MATCHES} матчей с известным результатом, сейчас ${ms.length}.`);
    return report(false);
  }
  const base = aggregate(ms).winrate ?? 0.5;
  const s = summarize(ms, {}, items, now);

  // 1. Form trend: last 20 vs the 80 before.
  const recent = ms.slice(0, 20);
  const before = ms.slice(20, 100);
  if (before.length >= 20) {
    const a = aggregate(recent).winrate!;
    const b = aggregate(before).winrate!;
    if (Math.abs(a - b) >= 0.1) {
      findings.push({
        id: a > b ? 'trend_up' : 'trend_down',
        kind: a > b ? 'strength' : 'weakness',
        title: a > b ? 'Форма растёт' : 'Спад в последних играх',
        detail: `Последние 20 игр: ${pct(a)} побед против ${pct(b)} в ${before.length} играх до этого.`,
        evidence: [`20 последних: ${aggregate(recent).wins} побед`, `${before.length} предыдущих: ${aggregate(before).wins} побед`],
        matchIds: recentIds(recent),
        sample: recent.length + before.length,
      });
    }
  } else limits.push('Тренд формы: нужно больше 40 матчей.');

  // 2. Hero pool.
  const heroMin = ms.length >= 150 ? 8 : 5;
  const heroes = s.byHero.filter((h) => h.matches >= heroMin).map((h) => ({ ...h, adj: shrink(h.wins, h.matches, base) }));
  const strong = heroes.filter((h) => h.adj >= base + 0.05).sort((a, b) => b.adj - a.adj).slice(0, 3);
  const weak = heroes.filter((h) => h.adj <= base - 0.05).sort((a, b) => a.adj - b.adj).slice(0, 3);
  const heroLine = (h: (typeof heroes)[number]) => `${heroName(h.key)}: ${h.wins}/${h.matches} (${pct(h.winrate ?? 0)})`;
  if (strong.length)
    findings.push({
      id: 'heroes_strong',
      kind: 'strength',
      title: 'Лучшие герои',
      detail: `На этих героях вы выигрываете заметно чаще своего среднего (${pct(base)}).`,
      evidence: strong.map(heroLine),
      matchIds: recentIds(ms.filter((m) => strong.some((h) => h.key === m.heroId))),
      sample: strong.reduce((a, h) => a + h.matches, 0),
    });
  if (weak.length)
    findings.push({
      id: 'heroes_weak',
      kind: 'weakness',
      title: 'Герои ниже среднего',
      detail: `На этих героях результат хуже вашего среднего (${pct(base)}).`,
      evidence: weak.map(heroLine),
      matchIds: recentIds(ms.filter((m) => weak.some((h) => h.key === m.heroId))),
      sample: weak.reduce((a, h) => a + h.matches, 0),
    });
  if (!heroes.length) limits.push(`Анализ героев: ни на одном герое нет ${heroMin}+ матчей.`);

  // 3. Deaths in losses.
  const wins = ms.filter((m) => m.won);
  const losses = ms.filter((m) => !m.won);
  if (wins.length >= 8 && losses.length >= 8) {
    const dw = aggregate(wins).deaths!;
    const dl = aggregate(losses).deaths!;
    if (dl >= 7 && dl >= dw * 1.5) {
      findings.push({
        id: 'deaths',
        kind: 'weakness',
        title: 'Смерти решают исход',
        detail: `В поражениях вы умираете в среднем ${f1(dl)} раза, в победах — ${f1(dw)}.`,
        evidence: [`Поражений: ${losses.length}, побед: ${wins.length}`, `Матчей с 10+ смертями: ${ms.filter((m) => m.deaths >= 10).length}`],
        matchIds: recentIds(losses.filter((m) => m.deaths >= 10)),
        sample: ms.length,
      });
    }
  }

  // 4. Benchmarks vs other players of the same hero (detailed matches only).
  const benchRows = detailed
    .map((m) => ({ m, p: myPlayer(details.get(m.matchId)!, m) }))
    .filter((x) => x.p?.benchmarks);
  if (benchRows.length >= 5) {
    const metrics = Object.keys(BENCH_LABELS)
      .map((k) => {
        const vals = benchRows.map((x) => x.p!.benchmarks![k]?.pct).filter((v): v is number => typeof v === 'number');
        return { k, n: vals.length, med: vals.length ? median(vals) : null };
      })
      .filter((x) => x.n >= 5 && x.med !== null) as Array<{ k: string; n: number; med: number }>;
    const lows = metrics.filter((x) => x.med < 0.35).sort((a, b) => a.med - b.med).slice(0, 2);
    const highs = metrics.filter((x) => x.med > 0.65).sort((a, b) => b.med - a.med).slice(0, 2);
    for (const x of lows)
      findings.push({
        id: `bench_${x.k}`,
        kind: 'weakness',
        title: `Слабое место: ${BENCH_LABELS[x.k]}`,
        detail: `По этому показателю вы в среднем лучше лишь ${pct(x.med)} игроков на тех же героях (медиана по ${x.n} разобранным матчам).`,
        evidence: [`Перцентиль OpenDota: ${pct(x.med)}`, `Матчей: ${x.n}`],
        matchIds: benchRows
          .filter((r) => (r.p!.benchmarks![x.k]?.pct ?? 1) < 0.3)
          .map((r) => r.m)
          .slice(0, 5)
          .map((m) => m.matchId),
        sample: x.n,
      });
    for (const x of highs)
      findings.push({
        id: `bench_${x.k}`,
        kind: 'strength',
        title: `Сильная сторона: ${BENCH_LABELS[x.k]}`,
        detail: `По этому показателю вы лучше ${pct(x.med)} игроков на тех же героях (медиана по ${x.n} матчам).`,
        evidence: [`Перцентиль OpenDota: ${pct(x.med)}`],
        matchIds: [],
        sample: x.n,
      });
  } else limits.push(`Сравнение с другими игроками: нужно 5+ матчей с деталями, загружено ${benchRows.length}.`);

  // 5. Game length.
  const [short, , long] = s.byDuration;
  if (short.matches >= 10 && long.matches >= 10 && short.winrate !== null && long.winrate !== null && Math.abs(short.winrate - long.winrate) >= 0.12) {
    const lateWorse = long.winrate < short.winrate;
    findings.push({
      id: lateWorse ? 'late_game' : 'early_game',
      kind: 'weakness',
      title: lateWorse ? 'Долгие игры даются хуже' : 'Короткие игры даются хуже',
      detail: `До 30 минут: ${pct(short.winrate)} побед (${short.matches}), дольше 45 минут: ${pct(long.winrate)} (${long.matches}).`,
      evidence: [`Средняя длительность: ${f1(s.total.durationMin ?? 0)} мин`],
      matchIds: recentIds(ms.filter((m) => !m.won && (lateWorse ? m.duration >= 45 * 60 : m.duration < 30 * 60))),
      sample: short.matches + long.matches,
    });
  }

  // 6. Lanes.
  const lanes = s.byLane.filter((l) => l.matches >= 10 && l.winrate !== null);
  if (lanes.length >= 2) {
    const sorted = [...lanes].sort((a, b) => b.winrate! - a.winrate!);
    const [top, bottom] = [sorted[0], sorted[sorted.length - 1]];
    if (top.winrate! - bottom.winrate! >= 0.08)
      findings.push({
        id: 'lanes',
        kind: 'info',
        title: `Лучше всего: ${LANE_LABELS[top.key]}`,
        detail: `${LANE_LABELS[top.key]}: ${pct(top.winrate!)} побед (${top.matches}); ${LANE_LABELS[bottom.key]}: ${pct(bottom.winrate!)} (${bottom.matches}).`,
        evidence: lanes.map((l) => `${LANE_LABELS[l.key]}: ${l.wins}/${l.matches}`),
        matchIds: [],
        sample: lanes.reduce((a, l) => a + l.matches, 0),
      });
  } else limits.push('Линии: OpenDota определяет линию только в разобранных матчах — их пока мало.');

  // 7. Party vs solo.
  const [solo, party] = s.byParty;
  if (solo.matches >= 10 && party.matches >= 10 && Math.abs((solo.winrate ?? 0) - (party.winrate ?? 0)) >= 0.1)
    findings.push({
      id: 'party',
      kind: 'info',
      title: (party.winrate ?? 0) > (solo.winrate ?? 0) ? 'В группе вы играете лучше' : 'Соло вы играете лучше',
      detail: `Соло: ${pct(solo.winrate ?? 0)} (${solo.matches}), в группе: ${pct(party.winrate ?? 0)} (${party.matches}).`,
      evidence: [],
      matchIds: [],
      sample: solo.matches + party.matches,
    });

  // 8. Key item timing in wins vs losses (parsed matches of the most played heroes).
  let timingChecked = false;
  for (const h of s.byHero.slice(0, 5)) {
    const hm = ms.filter((m) => m.heroId === h.key && m.purchaseTime && m.purchase);
    if (hm.length < 8) continue;
    const counts = new Map<string, number>();
    for (const m of hm) for (const k of Object.keys(m.purchase!)) counts.set(k, (counts.get(k) ?? 0) + 1);
    const byKey = new Map([...items.values()].map((i) => [i.key, i]));
    const key = [...counts.entries()]
      .filter(([k, c]) => (byKey.get(k)?.cost ?? 0) >= 1800 && c >= hm.length * 0.6)
      .sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!key) continue;
    timingChecked = true;
    const t = (m: PlayerMatch) => (m.purchase![key] ? m.purchaseTime![key] / m.purchase![key] / 60 : null);
    const tw = hm.filter((m) => m.won).map(t).filter((x): x is number => x !== null);
    const tl = hm.filter((m) => !m.won).map(t).filter((x): x is number => x !== null);
    if (tw.length < 4 || tl.length < 4) continue;
    const mw = median(tw);
    const ml = median(tl);
    if (ml - mw >= 3)
      findings.push({
        id: `timing:${h.key}:${key}`,
        kind: 'weakness',
        title: `${byKey.get(key)!.name} на ${heroName(h.key)} приходит поздно в поражениях`,
        detail: `Медиана покупки: ${f1(mw)} мин в победах и ${f1(ml)} мин в поражениях.`,
        evidence: [`Побед с предметом: ${tw.length}`, `Поражений с предметом: ${tl.length}`],
        matchIds: recentIds(hm.filter((m) => !m.won && (t(m) ?? 0) > mw + 3)),
        sample: tw.length + tl.length,
      });
  }
  if (!timingChecked) limits.push('Тайминги предметов: нужно 8+ разобранных матчей на одном герое.');

  // 9. Abandons.
  const abandoned = ms.filter((m) => (m.leaverStatus ?? 0) >= 2);
  if (abandoned.length)
    findings.push({
      id: 'abandons',
      kind: 'weakness',
      title: 'Покинутые матчи',
      detail: `В ${abandoned.length} матчах вы покинули игру.`,
      evidence: [],
      matchIds: recentIds(abandoned),
      sample: abandoned.length,
    });

  // 10. Hardest opponents.
  if (s.vsEnemies.worst.length)
    findings.push({
      id: 'enemies',
      kind: 'info',
      title: 'Неудобные противники',
      detail: 'Против этих героев вы выигрываете реже всего (с поправкой на размер выборки).',
      evidence: s.vsEnemies.worst.slice(0, 3).map((x) => `${heroName(x.heroId)}: ${x.wins}/${x.matches}`),
      matchIds: [],
      sample: s.vsEnemies.worst.slice(0, 3).reduce((a, x) => a + x.matches, 0),
    });

  const order = { weakness: 0, strength: 1, info: 2 } as const;
  findings.sort((a, b) => order[a.kind] - order[b.kind] || b.sample - a.sample);
  return report(true);
}
