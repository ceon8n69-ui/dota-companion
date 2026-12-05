import type { ModelLibraryStatus, ResolvedLoadoutModels, ViewerPreset } from '../../core/contracts/api';
import { visibleSlots, type LoadoutItem } from '../../core/cosmetics-engine/loadout';
import type { LibraryFile } from '../../core/model-library/keys';
import type { AppDb } from '../client';
import { heroCosmeticsBundle } from './cosmetics';

export const USER_EXPORT_LICENSE = 'user-export: файлы пользователя из его установленной копии игры, для личного просмотра';

/** Every model key the catalog can use: hero bases, item models, replacement models. */
export function knownModelKeys(db: AppDb): Set<string> {
  const rows = db.$client
    .prepare(
      `SELECT model_path AS k FROM heroes WHERE model_path IS NOT NULL
       UNION SELECT model_path FROM cosmetic_items WHERE model_path IS NOT NULL
       UNION SELECT target FROM cosmetic_compatibility WHERE rule = 'replaces_hero_model' AND target LIKE 'models/%'`,
    )
    .all() as Array<{ k: string }>;
  return new Set(rows.map((r) => r.k));
}

export function replaceModelLibrary(db: AppDb, root: string, matches: Map<string, LibraryFile>, joinPath: (root: string, rel: string) => string): void {
  db.$client.transaction(() => {
    db.$client.prepare(`DELETE FROM model_assets`).run();
    const ins = db.$client.prepare(
      `INSERT INTO model_assets (model_key, format, local_path, size_bytes, license) VALUES (?, ?, ?, ?, ?)`,
    );
    for (const [key, f] of matches) {
      const format = f.relativePath.toLowerCase().endsWith('.glb') ? 'glb' : 'gltf';
      ins.run(key, format, joinPath(root, f.relativePath), f.sizeBytes, USER_EXPORT_LICENSE);
    }
  })();
}

export function clearModelLibrary(db: AppDb): void {
  db.$client.prepare(`DELETE FROM model_assets`).run();
}

export function getModelAsset(db: AppDb, id: number): { id: number; localPath: string; format: string } | null {
  return (
    (db.$client.prepare(`SELECT id, local_path AS localPath, format FROM model_assets WHERE id = ?`).get(id) as
      | { id: number; localPath: string; format: string }
      | undefined) ?? null
  );
}

export function modelLibraryStatus(db: AppDb, libraryPath: string | null): ModelLibraryStatus {
  const q = (sql: string) => (db.$client.prepare(sql).get() as { n: number }).n;
  return {
    libraryPath,
    models: q(`SELECT count(*) AS n FROM model_assets`),
    heroesTotal: q(`SELECT count(*) AS n FROM heroes`),
    heroesWithModel: q(`SELECT count(*) AS n FROM heroes h WHERE EXISTS (SELECT 1 FROM model_assets m WHERE m.model_key = h.model_path)`),
    itemsWithModel: q(
      `SELECT count(*) AS n FROM cosmetic_items c WHERE c.is_default = 0 AND EXISTS (SELECT 1 FROM model_assets m WHERE m.model_key = c.model_path)`,
    ),
  };
}

function assetIdFor(db: AppDb, key: string | null): number | null {
  if (!key) return null;
  const row = db.$client.prepare(`SELECT id FROM model_assets WHERE model_key = ?`).get(key) as { id: number } | undefined;
  return row?.id ?? null;
}

/**
 * What to render for a hero + loadout: the base model (or its replacement) and one part per visible slot —
 * the chosen item, or the hero's default item for that slot.
 */
export function resolveLoadoutModels(db: AppDb, heroId: number, assignments: Record<string, number>): ResolvedLoadoutModels {
  const hero = db.$client.prepare(`SELECT model_path AS modelPath FROM heroes WHERE id = ?`).get(heroId) as
    | { modelPath: string | null }
    | undefined;
  const bundle = heroCosmeticsBundle(db, heroId);
  const modelPathById = new Map(
    (
      db.$client.prepare(`SELECT id, model_path AS modelPath FROM cosmetic_items WHERE hero_id = ?`).all(heroId) as Array<{
        id: number;
        modelPath: string | null;
      }>
    ).map((r) => [r.id, r.modelPath]),
  );
  const itemById = new Map(bundle.items.map((i) => [i.id, i]));
  const asLoadout = (id: number): LoadoutItem | undefined => {
    const i = itemById.get(id);
    return i && { id: i.id, heroId: i.heroId, slot: i.slot, type: i.type, nameEn: i.nameEn };
  };
  const loadoutAssignments = Object.fromEntries(Object.entries(assignments).map(([s, id]) => [s, asLoadout(id)]));
  const slots = visibleSlots(bundle.slots, loadoutAssignments, bundle.rules);

  let baseKey = hero?.modelPath ?? null;
  let replacedBy: number | null = null;
  let missingReplacement: string | null = null;
  for (const id of Object.values(assignments)) {
    const r = bundle.rules.find((x) => x.itemId === id && x.rule === 'replaces_hero_model' && x.target.startsWith('models/'));
    if (!r) continue;
    if (assetIdFor(db, r.target) || !assetIdFor(db, baseKey)) {
      baseKey = r.target;
      replacedBy = id;
    } else {
      missingReplacement = r.target;
    }
    break;
  }

  const defaults = new Map<string, number>();
  for (const i of bundle.items) if (i.isDefault && i.slot && !defaults.has(i.slot)) defaults.set(i.slot, i.id);

  const parts: ResolvedLoadoutModels['parts'] = [];
  for (const s of slots) {
    const chosen = assignments[s.slotName];
    const id = chosen ?? defaults.get(s.slotName);
    if (!id) continue;
    const key = modelPathById.get(id) ?? null;
    if (!key) continue; // taunts, effects and personas have no wearable mesh
    parts.push({
      slotName: s.slotName,
      itemId: id,
      itemName: itemById.get(id)?.nameEn ?? String(id),
      isDefault: !chosen,
      modelKey: key,
      assetId: assetIdFor(db, key),
      url: null,
    });
  }

  return {
    heroId,
    base: { modelKey: baseKey, assetId: assetIdFor(db, baseKey), url: null, replacedByItemId: replacedBy, missingReplacement },
    parts,
  };
}

const DEFAULT_PRESET: ViewerPreset = { lighting: 'studio', background: 'arena', autoRotate: false };

export function getViewerPreset(db: AppDb): ViewerPreset {
  const row = db.$client
    .prepare(`SELECT lighting, background, camera FROM viewer_presets WHERE is_default = 1 ORDER BY id LIMIT 1`)
    .get() as { lighting: string; background: string; camera: string | null } | undefined;
  if (!row) return DEFAULT_PRESET;
  const extra = row.camera ? (JSON.parse(row.camera) as { autoRotate?: boolean }) : {};
  return {
    lighting: row.lighting as ViewerPreset['lighting'],
    background: row.background as ViewerPreset['background'],
    autoRotate: !!extra.autoRotate,
  };
}

export function saveViewerPreset(db: AppDb, p: ViewerPreset): ViewerPreset {
  db.$client.transaction(() => {
    db.$client.prepare(`DELETE FROM viewer_presets WHERE is_default = 1`).run();
    db.$client
      .prepare(`INSERT INTO viewer_presets (name, lighting, background, camera, is_default) VALUES ('default', ?, ?, ?, 1)`)
      .run(p.lighting, p.background, JSON.stringify({ autoRotate: p.autoRotate }));
  })();
  return p;
}
