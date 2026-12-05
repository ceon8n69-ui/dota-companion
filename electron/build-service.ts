import type { BuildRecommendation, ProGame, TimingRow } from '../core/build-engine/types';
import { recommendBuild } from '../core/build-engine/engine';
import { fetchItemTimings, fetchProGames } from '../core/build-engine/opendota';
import { OPENDOTA_API } from '../core/draft-engine/opendota';
import type { AppDb } from '../database/client';
import * as repo from '../database/repositories/builds';
import { httpGet } from './draft-service';
import { logger } from './logger';

const TTL = 24 * 3600;
const base = () => process.env.OPENDOTA_BASE ?? OPENDOTA_API;

export interface BuildResult extends BuildRecommendation {
  dataFetchedAt: number | null;
  offline: boolean;
}

async function ensureData(db: AppDb, heroId: number, refresh: boolean) {
  const patches = repo.recentPatches(db, 2);
  const patch = patches[0] ?? 'unknown';
  const now = Math.floor(Date.now() / 1000);
  let pro = repo.getCache<ProGame[]>(db, heroId, 'pro');
  let timings = repo.getCache<TimingRow[]>(db, heroId, 'timings');
  const stale = (c: { patch: string; fetchedAt: number } | null) => !c || c.patch !== patch || now - c.fetchedAt > TTL;
  let offline = false;

  if (refresh || stale(pro) || stale(timings)) {
    try {
      const [p, t] = await Promise.all([fetchProGames(httpGet, heroId, patches, base()), fetchItemTimings(httpGet, heroId, base())]);
      repo.setCache(db, heroId, 'pro', p, patch, now);
      repo.setCache(db, heroId, 'timings', t, patch, now);
      pro = { payload: p, patch, fetchedAt: now };
      timings = { payload: t, patch, fetchedAt: now };
      logger.info(`Build data for hero ${heroId}: ${p.length} pro games, ${t.length} timing rows`);
    } catch (e) {
      offline = true;
      logger.warn(`Build data fetch failed for hero ${heroId}; using cache`, e);
      if (!pro && !timings && refresh) throw new Error(`Не удалось загрузить данные OpenDota: ${(e as Error).message}`);
    }
  }
  return { patches, pro, timings, offline };
}

export async function recommend(
  db: AppDb,
  input: { heroId: number; enemies: number[]; position: 1 | 2 | 3 | 4 | 5 | null; refresh?: boolean },
): Promise<BuildResult> {
  const hero = repo.heroInfo(db, input.heroId);
  if (!hero) throw new Error('Герой не найден');
  const { patches, pro, timings, offline } = await ensureData(db, input.heroId, !!input.refresh);
  const enemies = input.enemies.map((id) => repo.heroInfo(db, id)).filter((h): h is NonNullable<typeof h> => !!h);
  const rec = recommendBuild({
    hero,
    enemies,
    position: input.position,
    items: repo.itemCatalog(db),
    abilityKeyById: repo.abilityIdMap(db),
    talents: repo.heroTalents(db, input.heroId),
    pro: pro?.payload ?? [],
    timings: timings?.payload ?? [],
    patchNote: patches.length ? `про-матчи патчей ${patches.join(' и ')}; предметы публичных матчей — OpenDota` : 'нет данных о патче',
  });
  if (offline) rec.notes.unshift('Нет связи с OpenDota: показаны сохранённые данные.');
  if (!pro && !timings) rec.notes.unshift('Статистика сборок для героя ещё не загружалась. Подключитесь к интернету и нажмите «Обновить данные».');
  return { ...rec, dataFetchedAt: pro?.fetchedAt ?? timings?.fetchedAt ?? null, offline };
}

const BENCH_TTL = 7 * 86400;

/** OpenDota percentile benchmarks for a hero (GPM, XPM, last hits per minute...), cached for a week. */
export async function benchmarks(db: AppDb, heroId: number): Promise<{ heroId: number; metrics: Record<string, Array<{ percentile: number; value: number }>> } | null> {
  const now = Math.floor(Date.now() / 1000);
  const cached = repo.getCache<Record<string, Array<{ percentile: number; value: number }>>>(db, heroId, 'benchmarks');
  if (cached && now - cached.fetchedAt < BENCH_TTL) return { heroId, metrics: cached.payload };
  try {
    const res = await httpGet(`${base()}/benchmarks?hero_id=${heroId}`);
    const result = (res.json as { result?: Record<string, Array<{ percentile: number; value: number }>> } | null)?.result;
    if (res.status !== 200 || !result) throw new Error(`HTTP ${res.status}`);
    repo.setCache(db, heroId, 'benchmarks', result, repo.recentPatches(db, 1)[0] ?? 'unknown', now);
    return { heroId, metrics: result };
  } catch (e) {
    logger.warn(`Benchmarks for hero ${heroId} unavailable`, e);
    return cached ? { heroId, metrics: cached.payload } : null;
  }
}
