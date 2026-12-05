import type { CustomSetDto, SaveSetInput, SaveSetResult } from '../../core/contracts/api';
import { saveSetSchema } from '../../core/contracts/api';
import { validateLoadout, type LoadoutItem } from '../../core/cosmetics-engine/loadout';
import type { AppDb } from '../client';
import { heroCosmeticsBundle } from './cosmetics';

interface SetRow {
  id: number;
  heroId: number;
  heroName: string;
  name: string;
  isFavorite: number;
  createdAt: number;
  updatedAt: number;
}

const SELECT_SET = `SELECT s.id, s.hero_id AS heroId, h.localized_name AS heroName, s.name, s.is_favorite AS isFavorite,
  s.created_at AS createdAt, s.updated_at AS updatedAt FROM cosmetic_sets s JOIN heroes h ON h.id = s.hero_id`;

function hydrate(db: AppDb, row: SetRow): CustomSetDto {
  const items = db.$client
    .prepare(`SELECT slot_name AS slotName, item_id AS itemId FROM cosmetic_set_items WHERE set_id = ?`)
    .all(row.id) as Array<{ slotName: string; itemId: number }>;
  return {
    ...row,
    isFavorite: !!row.isFavorite,
    assignments: Object.fromEntries(items.map((i) => [i.slotName, i.itemId])),
  };
}

export function listSets(db: AppDb, heroId?: number | null): CustomSetDto[] {
  const rows = (
    heroId
      ? db.$client.prepare(`${SELECT_SET} WHERE s.hero_id = ? ORDER BY s.is_favorite DESC, s.updated_at DESC`).all(heroId)
      : db.$client.prepare(`${SELECT_SET} ORDER BY s.is_favorite DESC, s.updated_at DESC`).all()
  ) as SetRow[];
  return rows.map((r) => hydrate(db, r));
}

export function getSet(db: AppDb, id: number): CustomSetDto | null {
  const row = db.$client.prepare(`${SELECT_SET} WHERE s.id = ?`).get(id) as SetRow | undefined;
  return row ? hydrate(db, row) : null;
}

export function saveSet(db: AppDb, input: SaveSetInput): SaveSetResult {
  const data = saveSetSchema.parse(input);
  const bundle = heroCosmeticsBundle(db, data.heroId);
  if (!bundle.slots.length) throw new Error('Для героя нет данных о слотах экипировки');

  const itemById = new Map(bundle.items.map((i) => [i.id, i]));
  const assignments: Record<string, LoadoutItem | undefined> = {};
  for (const [slot, itemId] of Object.entries(data.assignments)) {
    const item = itemById.get(itemId);
    // Unknown id or another hero's item: build a stub so validation reports it.
    assignments[slot] = item ?? { id: itemId, heroId: null, slot: null, type: 'unknown', nameEn: `#${itemId}` };
  }
  const issues = validateLoadout(data.heroId, bundle.slots, assignments, bundle.rules);
  if (issues.some((i) => i.severity === 'error')) return { ok: false, set: null, issues };

  const id = db.$client.transaction(() => {
    let setId = data.id ?? null;
    if (setId) {
      const res = db.$client
        .prepare(`UPDATE cosmetic_sets SET name = ?, hero_id = ?, updated_at = unixepoch() WHERE id = ?`)
        .run(data.name, data.heroId, setId);
      if (res.changes === 0) throw new Error('Комплект не найден');
      db.$client.prepare(`DELETE FROM cosmetic_set_items WHERE set_id = ?`).run(setId);
    } else {
      setId = Number(
        db.$client.prepare(`INSERT INTO cosmetic_sets (hero_id, name) VALUES (?, ?)`).run(data.heroId, data.name)
          .lastInsertRowid,
      );
    }
    const ins = db.$client.prepare(`INSERT INTO cosmetic_set_items (set_id, slot_name, item_id) VALUES (?, ?, ?)`);
    for (const [slot, itemId] of Object.entries(data.assignments)) ins.run(setId, slot, itemId);
    return setId;
  })();

  return { ok: true, set: getSet(db, id), issues };
}

export function duplicateSet(db: AppDb, id: number): CustomSetDto {
  const src = getSet(db, id);
  if (!src) throw new Error('Комплект не найден');
  const newId = db.$client.transaction(() => {
    const nid = Number(
      db.$client
        .prepare(`INSERT INTO cosmetic_sets (hero_id, name) VALUES (?, ?)`)
        .run(src.heroId, `${src.name} (копия)`.slice(0, 80)).lastInsertRowid,
    );
    db.$client
      .prepare(`INSERT INTO cosmetic_set_items (set_id, slot_name, item_id) SELECT ?, slot_name, item_id FROM cosmetic_set_items WHERE set_id = ?`)
      .run(nid, id);
    return nid;
  })();
  return getSet(db, newId)!;
}

export function deleteSet(db: AppDb, id: number): void {
  db.$client.prepare(`DELETE FROM cosmetic_sets WHERE id = ?`).run(id);
}

export function toggleSetFavorite(db: AppDb, id: number): boolean {
  const row = db.$client.prepare(`SELECT is_favorite AS f FROM cosmetic_sets WHERE id = ?`).get(id) as { f: number } | undefined;
  if (!row) throw new Error('Комплект не найден');
  const next = row.f ? 0 : 1;
  db.$client.prepare(`UPDATE cosmetic_sets SET is_favorite = ?, updated_at = unixepoch() WHERE id = ?`).run(next, id);
  return !!next;
}
