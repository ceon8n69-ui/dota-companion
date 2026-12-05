import { applicableRules } from './rules';
import { enemyProfile } from './traits';
import type {
  BuildRecommendation,
  Confidence,
  HeroInfo,
  ItemInfo,
  ItemPick,
  Phase,
  ProGame,
  SituationalItem,
  SkillStep,
  TalentInfo,
  TalentTier,
  TimingRow,
} from './types';

export interface BuildInput {
  hero: HeroInfo;
  enemies: HeroInfo[];
  position: 1 | 2 | 3 | 4 | 5 | null;
  items: Map<string, ItemInfo>;
  abilityKeyById: Map<number, { key: string; name: string }>;
  talents: TalentInfo[];
  pro: ProGame[];
  timings: TimingRow[];
  patchNote: string;
}

const CONSUMABLES = new Set(['tpscroll', 'ward_observer', 'ward_sentry', 'ward_dispenser', 'smoke_of_deceit', 'dust', 'clarity', 'flask', 'enchanted_mango', 'faerie_fire', 'tango', 'tango_single', 'blood_grenade', 'famango', 'great_famango', 'greater_famango', 'cheese', 'refresher_shard', 'aegis', 'tome_of_knowledge', 'bottle']);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const fmtTime = (sec: number | null) => (sec === null ? '—' : sec <= 0 ? 'на старте' : `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`);
const pct = (x: number) => `${Math.round(x * 100)}%`;
export const confidenceFor = (games: number): Confidence => (games >= 150 ? 'high' : games >= 40 ? 'medium' : 'low');

export function inferRole(hero: HeroInfo, position: BuildInput['position']): 'core' | 'support' {
  if (position) return position <= 3 ? 'core' : 'support';
  const r = new Set(hero.roles.map((x) => x.toLowerCase()));
  return r.has('support') && !r.has('carry') ? 'support' : 'core';
}

export function recommendBuild(input: BuildInput): BuildRecommendation {
  const { hero, items, pro, timings } = input;
  const notes: string[] = [];
  const role = inferRole(hero, input.position);
  const games = pro.filter((g) => g.purchases?.length);
  const N = games.length;
  const proWinrate = pro.length ? pro.filter((g) => g.win).length / pro.length : null;

  // ── Item statistics from pro purchase logs ──
  type Agg = { games: number; wins: number; firstTimes: number[]; qty: number[]; laterContainer: number };
  const agg = new Map<string, Agg>();
  for (const g of games) {
    const first = new Map<string, number>();
    const qty = new Map<string, number>();
    for (const p of g.purchases!) {
      if (!first.has(p.key)) first.set(p.key, p.time);
      qty.set(p.key, (qty.get(p.key) ?? 0) + (p.time <= 0 ? 1 : 0));
    }
    for (const [key, t] of first) {
      const a = agg.get(key) ?? { games: 0, wins: 0, firstTimes: [], qty: [], laterContainer: 0 };
      a.games++;
      if (g.win) a.wins++;
      a.firstTimes.push(t);
      a.qty.push(qty.get(key) ?? 0);
      // Was this item later combined into a bought item that lists it as a component?
      const combined = [...first].some(([other, t2]) => t2 >= t && other !== key && (items.get(other)?.components ?? []).includes(key));
      if (combined) a.laterContainer++;
      agg.set(key, a);
    }
  }

  // ── Public timing stats ──
  const pub = new Map<string, { games: number; wins: number }>();
  for (const r of timings) {
    const p = pub.get(r.item) ?? { games: 0, wins: 0 };
    p.games += r.games;
    p.wins += r.wins;
    pub.set(r.item, p);
  }
  const publicGames = Math.max(0, ...[...pub.values()].map((p) => p.games));

  const pick = (key: string, phase: Phase, reason: string): ItemPick => {
    const a = agg.get(key);
    const p = pub.get(key);
    return {
      key,
      name: items.get(key)?.name ?? key,
      phase,
      share: a && N ? a.games / N : 0,
      games: a?.games ?? 0,
      medianTime: a ? median(a.firstTimes) : null,
      winrate: a && a.games ? a.wins / a.games : null,
      publicWinrate: p && p.games ? p.wins / p.games : null,
      publicGames: p?.games ?? 0,
      quantity: a ? Math.round((a.qty.reduce((x, y) => x + y, 0) / Math.max(1, a.qty.length)) * 10) / 10 : undefined,
      alternatives: [],
      reason,
    };
  };

  const starting: ItemPick[] = [];
  const early: ItemPick[] = [];
  const core: ItemPick[] = [];
  const late: ItemPick[] = [];

  if (N >= 5) {
    for (const [key, a] of agg) {
      const info = items.get(key);
      if (!info || info.isNeutral) continue;
      const share = a.games / N;
      const t = median(a.firstTimes) ?? 0;
      const isComponent = a.laterContainer / a.games >= 0.6;
      if (t <= 0 && share >= 0.25) {
        starting.push(pick(key, 'start', `Берут на старте в ${pct(share)} про-игр`));
        continue;
      }
      if (CONSUMABLES.has(key) || isComponent || share < 0.2) continue;
      const cost = info.cost ?? 0;
      if (cost < 500) continue;
      const phase: Phase = t < 900 && cost < 2500 ? 'early' : t < 1800 ? 'core' : 'late';
      const reason = `Покупают в ${pct(share)} про-игр, обычно к ${fmtTime(t)}`;
      (phase === 'early' ? early : phase === 'core' ? core : late).push(pick(key, phase, reason));
    }
    const byTime = (a: ItemPick, b: ItemPick) => (a.medianTime ?? 0) - (b.medianTime ?? 0);
    starting.sort((a, b) => b.share - a.share);
    early.sort(byTime);
    core.sort(byTime);
    late.sort((a, b) => b.share - a.share);
  } else {
    notes.push(`Мало про-матчей героя в текущих данных (${N}). Основная сборка не строится, остаются ситуативные советы и публичная статистика предметов.`);
  }

  // Alternatives: less popular expensive items bought in the same time window
  const pool = [...agg.entries()]
    .filter(([k, a]) => (items.get(k)?.cost ?? 0) >= 2000 && !CONSUMABLES.has(k) && N && a.games / N >= 0.05 && a.games / N < 0.2 && a.laterContainer / a.games < 0.6)
    .map(([k, a]) => ({ k, t: median(a.firstTimes) ?? 0 }));
  for (const c of [...core, ...late]) {
    c.alternatives = pool
      .filter((p) => Math.abs(p.t - (c.medianTime ?? 0)) < 600)
      .slice(0, 3)
      .map((p) => p.k);
  }

  // ── Situational items against the enemy draft ──
  const profile = enemyProfile(input.enemies);
  const situational: SituationalItem[] = [];
  if (input.enemies.length) {
    for (const rule of applicableRules(hero, role)) {
      if (!items.has(rule.item)) continue; // not in the current patch
      const r = rule.check(profile, hero);
      if (!r || r.strength <= 0) continue;
      const a = agg.get(rule.item);
      const share = a && N ? a.games / N : null;
      const reasons = [...r.reasons];
      if (share !== null && share >= 0.1) reasons.push(`Этот герой и так часто его собирает: ${pct(share)} про-игр`);
      const p = pub.get(rule.item);
      if (p && p.games >= 30) reasons.push(`В публичных играх на этом герое: ${pct(p.wins / p.games)} побед в ${p.games.toLocaleString('ru-RU')} играх`);
      situational.push({
        key: rule.item,
        name: items.get(rule.item)!.name,
        category: rule.category,
        score: r.strength * (share && share >= 0.1 ? 1.25 : 1),
        reasons,
        triggeredBy: [...new Set(r.heroes)],
        popularShare: share,
        confidence: r.strength >= 4 ? 'high' : r.strength >= 2.5 ? 'medium' : 'low',
      });
    }
    situational.sort((a, b) => b.score - a.score);
    if (!situational.length) notes.push('В драфте соперника нет явных угроз, под которые нужен особый предмет.');
  } else {
    notes.push('Добавьте героев соперника, чтобы получить предметы против конкретного драфта.');
  }

  // ── Skill order (pro games) ──
  const skillGames = pro.filter((g) => g.skills?.length);
  const skills: SkillStep[] = [];
  const talentKeys = new Set(input.talents.map((t) => t.key));
  const nameByKey = new Map([...input.abilityKeyById.values()].map((v) => [v.key, v.name]));
  const idByKey = new Map([...input.abilityKeyById].map(([id, v]) => [v.key, id]));
  if (skillGames.length >= 5) {
    for (let lvl = 0; lvl < 18; lvl++) {
      const counts = new Map<string, number>();
      let n = 0;
      for (const g of skillGames) {
        const id = g.skills![lvl];
        if (id === undefined) continue;
        const ab = input.abilityKeyById.get(id);
        if (!ab || talentKeys.has(ab.key) || ab.key.startsWith('special_bonus')) continue;
        counts.set(ab.key, (counts.get(ab.key) ?? 0) + 1);
        n++;
      }
      if (n < 3) continue;
      const [key, c] = [...counts].sort((a, b) => b[1] - a[1])[0];
      skills.push({ level: lvl + 1, abilityKey: key, name: nameByKey.get(key) ?? key, share: c / n, games: n });
    }
  }

  // ── Talents ──
  const talents: TalentTier[] = ([1, 2, 3, 4] as const).map((tier) => {
    const opts = input.talents.filter((t) => t.tier === tier);
    const stats = opts.map((t) => {
      const id = idByKey.get(t.key);
      const withIt = id === undefined ? [] : skillGames.filter((g) => g.skills!.includes(id));
      return { key: t.key, name: t.name, games: withIt.length, wins: withIt.filter((g) => g.win).length };
    });
    const total = stats.reduce((a, s) => a + s.games, 0);
    const options = stats.map((s) => ({ key: s.key, name: s.name, games: s.games, share: total ? s.games / total : 0, winrate: s.games ? s.wins / s.games : null }));
    const best = total >= 5 ? [...options].sort((a, b) => b.share - a.share)[0].key : null;
    return { heroLevel: ([10, 15, 20, 25] as const)[tier - 1], options, recommended: best };
  });

  // ── Purchase priority ──
  const priority: BuildRecommendation['priority'] = [
    ...starting.map((i) => ({ key: i.key, name: i.name, phase: 'start' as const, why: i.reason })),
    ...early.map((i) => ({ key: i.key, name: i.name, phase: 'early' as const, why: i.reason })),
  ];
  // Strong situational items are bought right after the first core item.
  const urgent = situational.filter((s) => s.confidence !== 'low').slice(0, 2);
  core.forEach((i, idx) => {
    priority.push({ key: i.key, name: i.name, phase: 'core', why: i.reason });
    if (idx === 0) for (const s of urgent) if (!priority.some((p) => p.key === s.key)) priority.push({ key: s.key, name: s.name, phase: 'situational', why: s.reasons[0] });
  });
  if (!core.length) for (const s of urgent) priority.push({ key: s.key, name: s.name, phase: 'situational', why: s.reasons[0] });
  for (const i of late) priority.push({ key: i.key, name: i.name, phase: 'late', why: i.reason });

  return {
    heroId: hero.id,
    role,
    sample: { proGames: N, proWinrate, publicGames, patchNote: input.patchNote },
    starting,
    early,
    core,
    late,
    situational,
    priority,
    skills,
    talents,
    notes,
  };
}
