import type { InventoryStatus } from '../../core/contracts/api';
import type { InventoryAsset } from '../../core/cosmetics-engine/steam-inventory';
import type { AppDb } from '../client';
import { deleteState, getState, setState } from './settings';

interface InventoryState {
  steamId: string;
  lastSyncAt: number;
}

export function replaceInventory(db: AppDb, steamId: string, assets: InventoryAsset[], matches: Map<string, number>): void {
  db.$client.transaction(() => {
    db.$client.prepare(`DELETE FROM steam_inventory`).run();
    const ins = db.$client.prepare(
      `INSERT INTO steam_inventory (asset_id, steam_id, item_id, market_hash_name, icon_url, tradable)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const a of assets) {
      ins.run(a.assetId, steamId, matches.get(a.assetId) ?? null, a.marketHashName, a.iconUrl, a.tradable ? 1 : 0);
    }
  })();
  setState<InventoryState>(db, 'inventory', { steamId, lastSyncAt: Math.floor(Date.now() / 1000) });
}

export function inventoryStatus(db: AppDb): InventoryStatus {
  const st = getState<InventoryState>(db, 'inventory');
  const row = db.$client
    .prepare(`SELECT count(*) AS total, count(DISTINCT item_id) AS matched FROM steam_inventory`)
    .get() as { total: number; matched: number };
  return {
    steamId: st?.steamId ?? null,
    lastSyncAt: st?.lastSyncAt ?? null,
    totalAssets: row.total,
    matchedItems: row.matched,
  };
}

export function clearInventory(db: AppDb): void {
  db.$client.prepare(`DELETE FROM steam_inventory`).run();
  deleteState(db, 'inventory');
}

export function catalogNames(db: AppDb): Array<{ id: number; nameEn: string }> {
  return db.$client.prepare(`SELECT id, name_en AS nameEn FROM cosmetic_items WHERE is_default = 0`).all() as Array<{
    id: number;
    nameEn: string;
  }>;
}
