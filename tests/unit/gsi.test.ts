import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { dotaPathsFromLibraryFolders, gsiConfigText, normalizeGsi, ownedItems, percentileOf } from '../../core/game-bridge/gsi';
import { parseKV } from '../../core/kv/parse';

const payload = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../fixtures/gsi-playing.json'), 'utf8'));

describe('game state integration', () => {
  it('normalizes a live packet', () => {
    const s = normalizeGsi(payload, new Map(), 1000);
    expect(s).toMatchObject({ matchId: '8123456789', phase: 'in_progress', clock: 845, team: 'dire' });
    expect(s.hero).toMatchObject({ id: 44, level: 12, alive: true, healthPercent: 74 });
    expect(s.player).toMatchObject({ kills: 4, deaths: 1, assists: 3, lastHits: 98, gpm: 560 });
    expect(s.items.inventory).toEqual(['power_treads', 'bfury', 'magic_wand']);
    expect(s.items.backpack).toEqual(['tango']);
    expect(s.items.stash).toEqual(['mithril_hammer']);
    expect(s.items.neutral).toBe('occult_bracelet');
    expect(s.abilities.map((a) => a.key)).toEqual(['phantom_assassin_stifling_dagger', 'phantom_assassin_phantom_strike', 'phantom_assassin_coup_de_grace']);
    expect([...ownedItems(s)]).toContain('mithril_hammer');
  });

  it('resolves hero by npc name and handles the main menu', () => {
    const s = normalizeGsi({ hero: { name: 'npc_dota_hero_axe' } }, new Map([['npc_dota_hero_axe', 2]]));
    expect(s.hero?.id).toBe(2);
    expect(normalizeGsi({ provider: { name: 'Dota 2' } }, new Map()).phase).toBe('menu');
  });

  it('writes a config Valve can parse', () => {
    const kv = parseKV(gsiConfigText(3017, 'abc123')) as Record<string, any>;
    const c = kv['Dota Companion'];
    expect(c.uri).toBe('http://127.0.0.1:3017/');
    expect(c.auth.token).toBe('abc123');
    expect(c.data.items).toBe('1');
  });

  it('finds Dota in Steam library folders', () => {
    const vdf = `"libraryfolders" { "0" { "path" "C:\\\\Program Files (x86)\\\\Steam" "apps" { "228980" "1" } } "1" { "path" "D:\\\\SteamLibrary" "apps" { "570" "35000000000" } } }`;
    expect(dotaPathsFromLibraryFolders(vdf, (...p) => p.join('\\'))).toEqual(['D:\\SteamLibrary\\steamapps\\common\\dota 2 beta']);
  });

  it('places a value among benchmark percentiles', () => {
    const t = [
      { percentile: 0.1, value: 355 },
      { percentile: 0.5, value: 577 },
      { percentile: 0.9, value: 783 },
    ];
    expect(percentileOf(577, t)).toBeCloseTo(0.5);
    expect(percentileOf(680, t)!).toBeGreaterThan(0.5);
    expect(percentileOf(2000, t)).toBe(0.9);
  });
});
