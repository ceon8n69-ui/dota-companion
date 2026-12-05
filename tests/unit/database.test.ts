import { beforeAll, describe, expect, it } from 'vitest';
import type { AppDb } from '../../database/client';
import { closeDatabase } from '../../database/client';
import {
  collectionSummary,
  getCosmetic,
  heroCosmeticsBundle,
  markViewed,
  recentViews,
  searchCosmetics,
  toggleFavorite,
} from '../../database/repositories/cosmetics';
import { getHero, listGameItems, listHeroes } from '../../database/repositories/heroes';
import { currentDataVersion, ingestBundle } from '../../database/repositories/ingest';
import { catalogNames, inventoryStatus, replaceInventory } from '../../database/repositories/inventory';
import { deleteSet, duplicateSet, getSet, listSets, saveSet } from '../../database/repositories/sets';
import { getSettings, updateSettings } from '../../database/repositories/settings';
import { matchInventory } from '../../core/cosmetics-engine/steam-inventory';
import { loadSeed, openTempDb, tempDbFile } from './helpers';

const PA = 44; // Phantom Assassin

describe('database with real seed data', () => {
  let db: AppDb;
  const file = tempDbFile();

  beforeAll(() => {
    db = openTempDb(file);
    ingestBundle(db, loadSeed(), 'seed');
  });

  it('records the current data version', () => {
    const v = currentDataVersion(db)!;
    expect(v.version).toBe(loadSeed().version);
    expect(v.origin).toBe('seed');
    expect(v.stats!.cosmetics).toBeGreaterThan(10000);
  });

  it('lists heroes, abilities and items', () => {
    const heroes = listHeroes(db);
    expect(heroes.length).toBeGreaterThan(120);
    const pa = getHero(db, PA)!;
    expect(pa.localizedName).toBe('Phantom Assassin');
    expect(pa.abilities.filter((a) => a.kind === 'ability').length).toBeGreaterThanOrEqual(4);
    expect(pa.abilities.filter((a) => a.kind === 'talent')).toHaveLength(8);
    expect(pa.slots.map((s) => s.slotName)).toContain('weapon');
    expect(listGameItems(db).find((i) => i.key === 'black_king_bar')?.cost).toBeGreaterThan(0);
  });

  it('covers every big cosmetic category', () => {
    for (const type of ['wearable', 'persona', 'bundle', 'taunt', 'effect', 'courier', 'ward', 'announcer', 'terrain', 'loading_screen', 'music']) {
      expect(searchCosmetics(db, { types: [type], limit: 1 }).total, type).toBeGreaterThan(0);
    }
    for (const rarity of ['arcana', 'immortal', 'legendary', 'mythical', 'rare', 'uncommon', 'common']) {
      expect(searchCosmetics(db, { rarities: [rarity], limit: 1, includeDefaults: true }).total, rarity).toBeGreaterThan(0);
    }
  });

  it('filters, searches and sorts', () => {
    const arcanaPa = searchCosmetics(db, { heroId: PA, rarities: ['arcana'] });
    expect(arcanaPa.items.some((i) => i.nameEn === 'Manifold Paradox')).toBe(true);
    const weapons = searchCosmetics(db, { heroId: PA, slot: 'weapon', limit: 500 });
    expect(weapons.items.every((i) => i.slot === 'weapon')).toBe(true);
    const q = searchCosmetics(db, { query: 'manifold' });
    expect(q.items[0].nameEn).toContain('Manifold');
    const byRarity = searchCosmetics(db, { heroId: PA, sort: 'rarity', limit: 20 }).items;
    expect(byRarity[0].rarityRank).toBeGreaterThanOrEqual(byRarity[byRarity.length - 1].rarityRank);
    const newest = searchCosmetics(db, { sort: 'newest', limit: 5 }).items;
    expect(newest[0].createdAt! >= newest[4].createdAt!).toBe(true);
  });

  it('builds the hero loadout bundle with defaults and official sets', () => {
    const b = heroCosmeticsBundle(db, PA);
    expect(b.items.some((i) => i.isDefault && i.ownership === 'owned')).toBe(true);
    expect(b.officialSets.length).toBeGreaterThan(5);
  });

  it('favorites, recent views and detail', () => {
    const id = searchCosmetics(db, { heroId: PA, limit: 1 }).items[0].id;
    expect(toggleFavorite(db, id)).toBe(true);
    expect(searchCosmetics(db, { favoritesOnly: true }).items.map((i) => i.id)).toEqual([id]);
    markViewed(db, id);
    expect(recentViews(db)[0].id).toBe(id);
    const d = getCosmetic(db, id)!;
    expect(d.isFavorite).toBe(true);
    expect(d.sourceId).toMatch(/^d2vpkr:items_game:/);
    expect(toggleFavorite(db, id)).toBe(false);
  });

  it('saves, rejects invalid, copies and deletes custom sets', () => {
    const b = heroCosmeticsBundle(db, PA);
    const weapon = b.items.find((i) => i.slot === 'weapon' && !i.isDefault)!;
    const head = b.items.find((i) => i.slot === 'head' && !i.isDefault)!;
    const res = saveSet(db, { heroId: PA, name: 'Ночной убийца', assignments: { weapon: weapon.id, head: head.id } });
    expect(res.ok).toBe(true);
    expect(res.set!.assignments).toEqual({ weapon: weapon.id, head: head.id });

    const bad = saveSet(db, { heroId: PA, name: 'Bad', assignments: { head: weapon.id } });
    expect(bad.ok).toBe(false);
    expect(bad.issues[0].code).toBe('slot_mismatch');

    const copy = duplicateSet(db, res.set!.id);
    expect(copy.name).toContain('копия');
    expect(listSets(db, PA)).toHaveLength(2);
    deleteSet(db, copy.id);
    expect(getSet(db, copy.id)).toBeNull();
  });

  it('computes ownership from inventory', () => {
    expect(collectionSummary(db).inventorySynced).toBe(false);
    expect(collectionSummary(db).unknown).toBeGreaterThan(0);
    const target = searchCosmetics(db, { query: 'Manifold Paradox', limit: 50 }).items.find((i) => i.nameEn === 'Manifold Paradox')!;
    const assets = [
      { assetId: '1', marketHashName: 'Inscribed Manifold Paradox', name: 'Manifold Paradox', iconUrl: null, tradable: true },
      { assetId: '2', marketHashName: 'Something Unknown', name: 'x', iconUrl: null, tradable: false },
    ];
    const { matches, unmatched } = matchInventory(assets, catalogNames(db));
    expect(matches.get('1')).toBe(target.id);
    expect(unmatched).toEqual(['Something Unknown']);
    replaceInventory(db, '76561198000000000', assets, matches);
    expect(inventoryStatus(db)).toMatchObject({ totalAssets: 2, matchedItems: 1 });
    expect(getCosmetic(db, target.id)!.ownership).toBe('owned');
    const s = collectionSummary(db);
    expect(s.inventorySynced).toBe(true);
    expect(s.unknown).toBe(0);
    expect(searchCosmetics(db, { ownership: 'owned' }).items.map((i) => i.id)).toEqual([target.id]);
  });

  it('keeps settings and user data after reopen and re-ingest', () => {
    updateSettings(db, { steamId: '76561198000000000' });
    closeDatabase(db);
    db = openTempDb(file);
    expect(getSettings(db).steamId).toBe('76561198000000000');
    ingestBundle(db, loadSeed(), 'online');
    expect(listSets(db, PA)).toHaveLength(1);
    expect(currentDataVersion(db)!.origin).toBe('online');
  });
});
