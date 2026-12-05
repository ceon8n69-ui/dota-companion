import {
  POSITIONS,
  type Confidence,
  type DraftAnalysis,
  type DraftState,
  type DraftStats,
  type Evidence,
  type HeroMeta,
  type HeroSuggestion,
  type Position,
  type TeamAnalysis,
  type WinCount,
} from './types';

/**
 * Additive logistic draft model.
 *  - each hero contributes the log-odds of its own win rate in the bracket (shrunk towards 50%);
 *  - each enemy pair adds the residual of their head-to-head result over what both win rates predict;
 *  - each allied pair adds the residual of their joint win rate.
 * Small samples are shrunk towards the expectation, so a 3–0 record barely moves anything.
 */

const HERO_PRIOR = 200; // pseudo-games pulling hero win rate to 50%
const PAIR_PRIOR = 120; // pseudo-games pulling pair results to the model expectation
const PP_PER_LOGIT = 25; // near 50%, 1 logit ≈ 25 percentage points

const logit = (p: number) => Math.log(p / (1 - p));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const clampP = (p: number) => Math.min(0.99, Math.max(0.01, p));

export function confidenceFor(games: number): Confidence {
  return games >= 1000 ? 'high' : games >= 200 ? 'medium' : 'low';
}
const CONF_RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };
const minConfidence = (list: Confidence[]): Confidence =>
  list.length ? list.reduce((a, b) => (CONF_RANK[a] <= CONF_RANK[b] ? a : b)) : 'low';

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const fmtGames = (n: number) => n.toLocaleString('ru-RU');

export class DraftModel {
  private heroLogit = new Map<number, number>();
  private names: Map<number, string>;
  private positionShare = new Map<number, number[]>(); // index 1..5

  constructor(
    readonly stats: DraftStats,
    readonly heroes: HeroMeta[],
  ) {
    this.names = new Map(heroes.map((h) => [h.id, h.name]));
    for (const h of heroes) {
      const wc = stats.heroes.get(h.id) ?? { games: 0, wins: 0 };
      this.heroLogit.set(h.id, logit(clampP((wc.wins + HERO_PRIOR * 0.5) / (wc.games + HERO_PRIOR))));
      this.positionShare.set(h.id, positionShares(h, stats.positions.get(h.id)));
    }
  }

  name(id: number): string {
    return this.names.get(id) ?? `#${id}`;
  }

  L(id: number): number {
    return this.heroLogit.get(id) ?? 0;
  }

  heroWinrate(id: number): WinCount & { rate: number } {
    const wc = this.stats.heroes.get(id) ?? { games: 0, wins: 0 };
    return { ...wc, rate: wc.games ? wc.wins / wc.games : 0.5 };
  }

  /** Residual log-odds of a vs b (positive: a does better against b than their win rates predict). */
  matchup(a: number, b: number): { adv: number; games: number; rate: number } {
    // Stored in both directions (a:b and b:a describe the same games); fall back to the mirror row.
    const ab = this.stats.matchups.get(`${a}:${b}`);
    const ba = ab ? undefined : this.stats.matchups.get(`${b}:${a}`);
    const games = ab?.games ?? ba?.games ?? 0;
    const wins = ab ? ab.wins : ba ? ba.games - ba.wins : 0;
    const base = this.L(a) - this.L(b);
    if (!games) return { adv: 0, games: 0, rate: sigmoid(base) };
    const expected = sigmoid(base);
    const shrunk = clampP((wins + PAIR_PRIOR * expected) / (games + PAIR_PRIOR));
    return { adv: logit(shrunk) - base, games, rate: wins / games };
  }

  synergy(a: number, b: number): { adv: number; games: number; rate: number } {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    const wc = this.stats.synergy.get(key);
    const base = this.L(a) + this.L(b);
    if (!wc?.games) return { adv: 0, games: 0, rate: sigmoid(base) };
    const expected = sigmoid(base);
    const shrunk = clampP((wc.wins + PAIR_PRIOR * expected) / (wc.games + PAIR_PRIOR));
    return { adv: logit(shrunk) - base, games: wc.games, rate: wc.wins / wc.games };
  }

  /** Log-odds that `team` beats `enemy`. */
  teamScore(team: number[], enemy: number[]): number {
    let s = 0;
    for (const h of team) s += this.L(h);
    for (const h of enemy) s -= this.L(h);
    for (let i = 0; i < team.length; i++) for (let j = i + 1; j < team.length; j++) s += this.synergy(team[i], team[j]).adv;
    for (let i = 0; i < enemy.length; i++) for (let j = i + 1; j < enemy.length; j++) s -= this.synergy(enemy[i], enemy[j]).adv;
    for (const a of team) for (const b of enemy) s += this.matchup(a, b).adv;
    return s;
  }

  positionShareOf(heroId: number): number[] {
    return this.positionShare.get(heroId) ?? [0, 0.2, 0.2, 0.2, 0.2, 0.2];
  }

  /** Most likely distinct positions for a team (exhaustive search, ≤ 120 permutations). */
  assignPositions(team: number[]): Array<{ heroId: number; position: Position; share: number }> {
    if (!team.length) return [];
    let best: Position[] = [];
    let bestScore = -Infinity;
    const rec = (i: number, used: Set<Position>, cur: Position[], score: number) => {
      if (i === team.length) {
        if (score > bestScore) {
          bestScore = score;
          best = [...cur];
        }
        return;
      }
      const share = this.positionShareOf(team[i]);
      for (const p of POSITIONS) {
        if (used.has(p)) continue;
        used.add(p);
        cur.push(p);
        rec(i + 1, used, cur, score + Math.log(Math.max(share[p], 1e-3)));
        cur.pop();
        used.delete(p);
      }
    };
    rec(0, new Set(), [], 0);
    return team.map((heroId, i) => ({ heroId, position: best[i], share: this.positionShareOf(heroId)[best[i]] }));
  }

  matchupEvidence(a: number, b: number, perspective: 'for' | 'against' = 'for'): Evidence {
    const m = this.matchup(a, b);
    const impact = m.adv * PP_PER_LOGIT;
    const text =
      perspective === 'for'
        ? `Против ${this.name(b)}: ${pct(m.rate)} побед в ${fmtGames(m.games)} играх`
        : `${this.name(b)} против ${this.name(a)}: у ${this.name(a)} ${pct(m.rate)} побед в ${fmtGames(m.games)} играх`;
    return { kind: 'matchup', text, impact, games: m.games, confidence: confidenceFor(m.games) };
  }

  synergyEvidence(a: number, b: number): Evidence {
    const s = this.synergy(a, b);
    return {
      kind: 'synergy',
      text: `Вместе с ${this.name(b)}: ${pct(s.rate)} побед в ${fmtGames(s.games)} играх`,
      impact: s.adv * PP_PER_LOGIT,
      games: s.games,
      confidence: confidenceFor(s.games),
    };
  }

  heroEvidence(h: number): Evidence {
    const w = this.heroWinrate(h);
    return {
      kind: 'hero',
      text: `${this.name(h)}: ${pct(w.rate)} побед в ${fmtGames(w.games)} играх на этом ранге`,
      impact: this.L(h) * PP_PER_LOGIT,
      games: w.games,
      confidence: confidenceFor(w.games),
    };
  }
}

/** Position prior from hero roles, combined with observed games per position. */
export function positionShares(hero: HeroMeta, observed?: number[]): number[] {
  const prior = [0, 1, 1, 1, 1, 1];
  const r = new Set(hero.roles.map((x) => x.toLowerCase()));
  if (r.has('carry')) {
    prior[1] += 4;
    prior[2] += 1.5;
  }
  if (r.has('support')) {
    prior[5] += 4;
    prior[4] += 3.5;
  }
  if (r.has('initiator') || r.has('durable')) prior[3] += 2.5;
  if (r.has('nuker') || r.has('escape')) prior[2] += 1;
  const sumPrior = prior.slice(1).reduce((a, b) => a + b, 0);
  const obs = observed ?? [0, 0, 0, 0, 0, 0];
  const PRIOR_WEIGHT = 15; // pseudo-games
  const total = obs.slice(1).reduce((a, b) => a + b, 0) + PRIOR_WEIGHT;
  return prior.map((p, i) => (i === 0 ? 0 : ((obs[i] ?? 0) + (PRIOR_WEIGHT * p) / sumPrior) / total));
}

export function analyzeDraft(model: DraftModel, state: DraftState, limit = 12): DraftAnalysis {
  const { stats } = model;
  const radiant = unique(state.radiant);
  const dire = unique(state.dire);
  const mine = state.mySide === 'radiant' ? radiant : dire;
  const enemy = state.mySide === 'radiant' ? dire : radiant;
  const taken = new Set([...radiant, ...dire, ...unique(state.bans)]);
  const notes: string[] = [];

  if (stats.matches < 2000) {
    notes.push(`Мало данных: ${stats.matches.toLocaleString('ru-RU')} матчей за ${stats.days} дн. Выводы ненадёжны — синхронизируйте статистику.`);
  }

  const radiantWinProbability = radiant.length || dire.length ? sigmoid(model.teamScore(radiant, dire)) : null;

  const teams = [team(model, 'radiant', radiant, dire), team(model, 'dire', dire, radiant)] as [TeamAnalysis, TeamAnalysis];

  // Threats for the user's hero
  const threats =
    state.myHeroId && mine.includes(state.myHeroId)
      ? enemy
          .map((e) => {
            const m = model.matchup(state.myHeroId!, e);
            return {
              heroId: e,
              impact: m.adv * PP_PER_LOGIT,
              text: `${model.name(state.myHeroId!)} против ${model.name(e)}: ${pct(m.rate)} побед в ${m.games.toLocaleString('ru-RU')} играх`,
              games: m.games,
              confidence: confidenceFor(m.games),
            };
          })
          .sort((a, b) => a.impact - b.impact)
      : [];

  // Suggestions for the next pick on my side
  const suggestions: HeroSuggestion[] = [];
  if (mine.length < 5) {
    const minePositions = model.assignPositions(mine);
    const openPositions = POSITIONS.filter((p) => !minePositions.some((x) => x.position === p));
    const wanted = state.myPosition && openPositions.includes(state.myPosition) ? [state.myPosition] : openPositions;
    const baseScore = model.teamScore(mine, enemy);

    const scored = model.heroes
      .filter((h) => !taken.has(h.id))
      .map((h) => {
        const reasons: Evidence[] = [model.heroEvidence(h.id)];
        let delta = model.L(h.id);
        // Pairs without any games add nothing and are not shown as reasons.
        for (const e of enemy) {
          const ev = model.matchupEvidence(h.id, e);
          delta += ev.impact / PP_PER_LOGIT;
          if (ev.games > 0) reasons.push(ev);
        }
        for (const a of mine) {
          const ev = model.synergyEvidence(h.id, a);
          delta += ev.impact / PP_PER_LOGIT;
          if (ev.games > 0) reasons.push(ev);
        }
        const share = model.positionShareOf(h.id);
        const position = wanted.reduce((best, p) => (share[p] > share[best] ? p : best), wanted[0]);
        return { h, delta, reasons, position, fit: share[position] };
      })
      .filter((c) => !state.myPosition || c.fit >= 0.12);

    const mean = scored.reduce((a, c) => a + c.delta, 0) / Math.max(1, scored.length);
    scored.sort((a, b) => b.delta - a.delta);
    for (const c of scored.slice(0, limit)) {
      const top = c.reasons
        .filter((r) => r.kind !== 'hero' || Math.abs(r.impact) >= 0.5)
        .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact))
        .slice(0, 4);
      const posReason: Evidence = {
        kind: 'position',
        text: `Позиция ${c.position}: ${Math.round(c.fit * 100)}% игр героя на этой роли`,
        impact: 0,
        games: 0,
        confidence: c.fit >= 0.35 ? 'high' : c.fit >= 0.2 ? 'medium' : 'low',
      };
      suggestions.push({
        heroId: c.h.id,
        score: sigmoid(baseScore + c.delta),
        delta: (c.delta - mean) * PP_PER_LOGIT,
        position: c.position,
        positionFit: c.fit,
        reasons: [...top, posReason],
        confidence:
          // Without head-to-head data for most of the draft the estimate rests on win rates alone.
          enemy.length + mine.length > 0 && c.reasons.filter((r) => r.kind !== 'hero').length < (enemy.length + mine.length) / 2
            ? 'low'
            : minConfidence(top.filter((r) => r.kind !== 'hero').map((r) => r.confidence).concat(model.heroEvidence(c.h.id).confidence)),
      });
    }
  }

  return {
    patch: stats.patch,
    bracket: stats.bracket,
    sample: { matches: stats.matches, days: stats.days },
    radiantWinProbability,
    teams,
    threats,
    suggestions,
    notes,
  };
}

function team(model: DraftModel, side: 'radiant' | 'dire', heroes: number[], enemy: number[]): TeamAnalysis {
  const ev: Evidence[] = [];
  for (let i = 0; i < heroes.length; i++)
    for (let j = i + 1; j < heroes.length; j++) {
      const e = model.synergyEvidence(heroes[i], heroes[j]);
      ev.push({ ...e, text: `${model.name(heroes[i])} + ${model.name(heroes[j])}: ${e.text.split(': ')[1]}` });
    }
  for (const a of heroes)
    for (const b of enemy) {
      const e = model.matchupEvidence(a, b);
      ev.push({ ...e, text: `${model.name(a)} против ${model.name(b)}: ${e.text.split(': ')[1]}` });
    }
  for (const h of heroes) ev.push(model.heroEvidence(h));
  const meaningful = ev.filter((e) => Math.abs(e.impact) >= 0.5 && (e.kind === 'hero' || e.games > 0));
  return {
    side,
    heroes,
    positions: model.assignPositions(heroes),
    strengths: meaningful.filter((e) => e.impact > 0).sort((a, b) => b.impact - a.impact).slice(0, 5),
    weaknesses: meaningful.filter((e) => e.impact < 0).sort((a, b) => a.impact - b.impact).slice(0, 5),
  };
}

function unique(list: number[]): number[] {
  return [...new Set(list.filter((x) => Number.isInteger(x) && x > 0))];
}
