import { beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { matchLibraryFiles, normalizeModelKey } from '../../core/model-library/keys';
import type { AppDb } from '../../database/client';
import { ingestBundle } from '../../database/repositories/ingest';
import {
  getViewerPreset,
  knownModelKeys,
  modelLibraryStatus,
  replaceModelLibrary,
  resolveLoadoutModels,
  saveViewerPreset,
} from '../../database/repositories/models';
import { searchCosmetics } from '../../database/repositories/cosmetics';
import { loadSeed, openTempDb } from './helpers';

describe('model keys', () => {
  it('normalizes game and file paths', () => {
    expect(normalizeModelKey('models/heroes/Axe/axe.vmdl')).toBe('models/heroes/axe/axe');
    expect(normalizeModelKey('C:\\export\\models\\heroes\\axe\\axe.glb')).toBe('c:/export/models/heroes/axe/axe');
  });

  it('matches files by path suffix, then by unique name, preferring .glb', () => {
    const wanted = ['models/heroes/axe/axe', 'models/items/axe/helm/helm', 'models/heroes/lina/lina'];
    const m = matchLibraryFiles(
      [
        { relativePath: 'export/models/heroes/axe/axe.gltf', sizeBytes: 1 },
        { relativePath: 'export/models/heroes/axe/axe.glb', sizeBytes: 2 },
        { relativePath: 'heroes/lina/lina.glb', sizeBytes: 3 }, // folder chosen below "models/"
        { relativePath: 'misc/helm.glb', sizeBytes: 4 }, // unique base name
        { relativePath: 'textures/x.png', sizeBytes: 5 },
      ],
      wanted,
    );
    expect(m.get('models/heroes/axe/axe')?.sizeBytes).toBe(2);
    expect(m.get('models/heroes/lina/lina')?.sizeBytes).toBe(3);
    expect(m.get('models/items/axe/helm/helm')?.sizeBytes).toBe(4);
  });
});

describe('loadout model resolution', () => {
  let db: AppDb;
  const PA = 44;
  beforeAll(() => {
    db = openTempDb();
    ingestBundle(db, loadSeed(), 'seed');
  });

  it('knows hero and item model keys', () => {
    const keys = knownModelKeys(db);
    expect(keys.has('models/heroes/phantom_assassin/phantom_assassin')).toBe(true);
    expect(keys.has('models/heroes/phantom_assassin/pa_arcana_weapons')).toBe(true);
  });

  it('uses defaults for empty slots and the chosen item where assigned', () => {
    const files = [
      { relativePath: 'models/heroes/phantom_assassin/phantom_assassin.glb', sizeBytes: 1 },
      { relativePath: 'models/heroes/phantom_assassin/pa_arcana_weapons.glb', sizeBytes: 1 },
    ];
    replaceModelLibrary(db, '/lib', matchLibraryFiles(files, knownModelKeys(db)), (r, rel) => path.posix.join(r, rel));
    const arcana = searchCosmetics(db, { query: 'Manifold Paradox', limit: 20 }).items.find((i) => i.nameEn === 'Manifold Paradox')!;

    const plain = resolveLoadoutModels(db, PA, {});
    expect(plain.base.assetId).not.toBeNull();
    expect(plain.parts.find((p) => p.slotName === 'weapon')).toMatchObject({ isDefault: true, assetId: null });

    const withArcana = resolveLoadoutModels(db, PA, { weapon: arcana.id });
    expect(withArcana.parts.find((p) => p.slotName === 'weapon')).toMatchObject({ itemId: arcana.id, isDefault: false });
    expect(withArcana.parts.find((p) => p.slotName === 'weapon')!.assetId).not.toBeNull();
    expect(withArcana.base.missingReplacement).toBe('models/heroes/phantom_assassin/pa_arcana'); // falls back to the standard body
    expect(withArcana.base.replacedByItemId).toBeNull();
    expect(modelLibraryStatus(db, '/lib')).toMatchObject({ models: 2, heroesWithModel: 1 });

    replaceModelLibrary(
      db,
      '/lib',
      matchLibraryFiles([...files, { relativePath: 'models/heroes/phantom_assassin/pa_arcana.glb', sizeBytes: 1 }], knownModelKeys(db)),
      (r, rel) => path.posix.join(r, rel),
    );
    const replaced = resolveLoadoutModels(db, PA, { weapon: arcana.id });
    expect(replaced.base).toMatchObject({ modelKey: 'models/heroes/phantom_assassin/pa_arcana', replacedByItemId: arcana.id, missingReplacement: null });
  });

  it('switches the base model when a persona is equipped', () => {
    const persona = searchCosmetics(db, { query: 'Acolyte of the Lost Arts', types: ['persona'] }).items[0];
    const r = resolveLoadoutModels(db, 74, { persona_selector: persona.id }); // Invoker
    expect(r.base.modelKey).toBe('models/heroes/invoker_kid/invoker_kid');
    expect(r.base.replacedByItemId).toBe(persona.id);
    expect(r.parts.some((p) => p.slotName.endsWith('_persona_1') && p.isDefault)).toBe(true);
    expect(r.parts.some((p) => p.slotName === 'head')).toBe(false);
  });

  it('stores viewer preset', () => {
    expect(getViewerPreset(db).lighting).toBe('studio');
    saveViewerPreset(db, { lighting: 'night', background: 'dire', autoRotate: true });
    expect(getViewerPreset(db)).toEqual({ lighting: 'night', background: 'dire', autoRotate: true });
  });
});
