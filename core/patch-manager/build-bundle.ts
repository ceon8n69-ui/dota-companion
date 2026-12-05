import { createHash } from 'node:crypto';
import { parseHeroScript } from '../cosmetics-engine/parse-hero-slots';
import { parseItemsGame, parseLocalization } from '../cosmetics-engine/parse-items-game';
import { SOURCES } from './sources';
import {
  latestPatch,
  transformAbilities,
  transformHeroes,
  transformItems,
  transformPatches,
} from './transform-dotaconstants';
import type { DataBundle, SlotRecord, SourceStamp, TextFetcher } from './types';

export type ProgressFn = (step: string, done: number, total: number) => void;

const hash = (s: string) => createHash('sha1').update(s).digest('hex');

/** Download every upstream source and produce a normalized DataBundle. */
export async function buildBundle(fetchText: TextFetcher, onProgress: ProgressFn = () => {}): Promise<DataBundle> {
  const sources: SourceStamp[] = [];
  const get = async (id: string, url: string) => {
    const text = await fetchText(url);
    sources.push({ id, url, contentHash: hash(text) });
    return text;
  };

  const TOTAL = 9;
  onProgress('Герои, предметы, способности', 0, TOTAL);
  const [heroesTxt, heroAbTxt, abilitiesTxt, itemsTxt, patchTxt, abilityIdsTxt] = await Promise.all([
    get('dotaconstants:heroes', SOURCES.heroes),
    get('dotaconstants:hero_abilities', SOURCES.heroAbilities),
    get('dotaconstants:abilities', SOURCES.abilities),
    get('dotaconstants:items', SOURCES.items),
    get('dotaconstants:patch', SOURCES.patch),
    get('dotaconstants:ability_ids', SOURCES.abilityIds),
  ]);
  const heroes = transformHeroes(JSON.parse(heroesTxt));
  const items = transformItems(JSON.parse(itemsTxt));
  const { abilities, heroAbilities } = transformAbilities(JSON.parse(abilitiesTxt), JSON.parse(heroAbTxt), heroes, JSON.parse(abilityIdsTxt));
  const patches = transformPatches(JSON.parse(patchTxt));
  onProgress('Слоты экипировки героев', 2, TOTAL);

  const slots: SlotRecord[] = [];
  const queue = [...heroes];
  const workers = Array.from({ length: 8 }, async () => {
    for (let h = queue.shift(); h; h = queue.shift()) {
      const text = await fetchText(SOURCES.heroScript(h.npcName));
      const parsed = parseHeroScript(text, h.npcName, h.id);
      slots.push(...parsed.slots);
      h.modelPath = parsed.modelPath;
    }
  });
  await Promise.all(workers);
  sources.push({
    id: 'd2vpkr:heroes',
    url: SOURCES.heroScript('*'),
    contentHash: hash(JSON.stringify(slots.map((s) => [s.heroId, s.slotName]))),
  });

  onProgress('Косметика (items_game)', 4, TOTAL);
  const [itemsGameText, enText, ruText] = await Promise.all([
    get('d2vpkr:items_game', SOURCES.itemsGame),
    get('d2vpkr:items_english', SOURCES.itemsEnglish),
    get('d2vpkr:items_russian', SOURCES.itemsRussian),
  ]);
  onProgress('Разбор косметики', 7, TOTAL);
  const { cosmetics, compatibility, officialSets } = parseItemsGame({
    itemsGameText,
    locEn: parseLocalization(enText),
    locRu: parseLocalization(ruText),
    heroIdByNpc: new Map(heroes.map((h) => [h.npcName, h.id])),
    slots,
  });

  const patch = latestPatch(patches);
  const version = `${patch ?? 'unknown'}+${hash(sources.map((s) => s.contentHash).sort().join('')).slice(0, 10)}`;
  onProgress('Готово', TOTAL, TOTAL);
  return {
    formatVersion: 1,
    version,
    patch,
    generatedAt: new Date().toISOString(),
    sources,
    patches,
    heroes,
    items,
    abilities,
    heroAbilities,
    cosmetics,
    slots,
    compatibility,
    officialSets,
  };
}

export function bundleStats(b: DataBundle): Record<string, number> {
  return {
    heroes: b.heroes.length,
    items: b.items.length,
    abilities: b.abilities.length,
    cosmetics: b.cosmetics.length,
    slots: b.slots.length,
    officialSets: b.officialSets.length,
    compatibilityRules: b.compatibility.length,
  };
}

export function isDataBundle(x: unknown): x is DataBundle {
  const b = x as DataBundle;
  return (
    !!b &&
    b.formatVersion === 1 &&
    typeof b.version === 'string' &&
    Array.isArray(b.heroes) &&
    Array.isArray(b.cosmetics) &&
    Array.isArray(b.slots)
  );
}
