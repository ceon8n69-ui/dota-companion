/**
 * Icons straight from the user's own Dota 2 installation (game/dota/pak01_dir.vpk).
 * Read-only: the game files are opened for reading and never modified.
 * Covers every cosmetic (econ) icon, plus hero, item and ability icons as a fallback for the CDN.
 */
import fs from 'node:fs';
import type { GameIconsStatus } from '../core/contracts/api';
import { decodeVtex, type DecodedImage } from '../core/game-files/vtex';
import { dotaPakPath, VpkPackage } from '../core/game-files/vpk';
import type { AppDb } from '../database/client';
import { getSettings } from '../database/repositories/settings';
import { detectDotaPaths } from './live-service';
import { logger } from './logger';

const PREFIX = 'panorama/images/';
let pkg: { file: string; mtimeMs: number; vpk: VpkPackage } | null = null;
let lastError: string | null = null;
let resolvedRoot: string | null = null;

/** Paths inside the package for an asset kind/key, in preference order. */
export function gameIconPaths(kind: string, key: string): string[] {
  const k = key.toLowerCase();
  switch (kind) {
    case 'hero':
      return [`${PREFIX}heroes/npc_dota_hero_${k}_png.vtex_c`, `${PREFIX}heroes/selection/npc_dota_hero_${k}_png.vtex_c`];
    case 'item':
      return [`${PREFIX}items/${k.replace(/^item_/, '')}_png.vtex_c`];
    case 'ability':
      return [`${PREFIX}spellicons/${k}_png.vtex_c`];
    case 'econ':
      return [`${PREFIX}${k}_png.vtex_c`, `${PREFIX}${k}_jpg.vtex_c`, `${PREFIX}${k}_psd.vtex_c`];
    default:
      return [];
  }
}

async function dotaRoot(db: AppDb): Promise<string | null> {
  const configured = getSettings(db).gsi.dotaPath;
  if (configured) return configured;
  resolvedRoot ??= (await detectDotaPaths())[0] ?? null;
  return resolvedRoot;
}

/** Opens (or re-opens after a game update) the package index. */
export async function gamePackage(db: AppDb): Promise<VpkPackage | null> {
  const root = await dotaRoot(db);
  if (!root) {
    lastError = 'Папка Dota 2 не найдена';
    return null;
  }
  const file = dotaPakPath(root);
  try {
    const { mtimeMs } = await fs.promises.stat(file);
    if (pkg && pkg.file === file && pkg.mtimeMs === mtimeMs) return pkg.vpk;
    const t0 = Date.now();
    const vpk = new VpkPackage(file, (p) => p.startsWith(PREFIX));
    pkg = { file, mtimeMs, vpk };
    lastError = null;
    logger.info(`Dota 2 package indexed: ${vpk.entries.size} images in ${Date.now() - t0} ms`);
    return vpk;
  } catch (e) {
    lastError = `Не удалось прочитать ${file}: ${(e as Error).message}`;
    logger.warn(lastError);
    pkg = null;
    return null;
  }
}

export async function iconFromGame(db: AppDb, kind: string, key: string): Promise<DecodedImage | null> {
  const vpk = await gamePackage(db);
  if (!vpk) return null;
  for (const p of gameIconPaths(kind, key)) {
    const buf = vpk.has(p) ? vpk.read(p) : null;
    if (!buf) continue;
    try {
      const img = decodeVtex(buf);
      if (img) return img;
      logger.warn(`Unsupported texture format: ${p}`);
    } catch (e) {
      logger.warn(`Texture decode failed: ${p}`, e);
    }
  }
  return null;
}

/** How many of the app's heroes/items/abilities/cosmetics have an icon in the installed game. */
export async function gameIconsStatus(db: AppDb): Promise<GameIconsStatus> {
  const vpk = await gamePackage(db);
  const root = await dotaRoot(db);
  const c = db.$client;
  const sets: Array<{ kind: 'hero' | 'item' | 'ability' | 'econ'; label: string; keys: Array<{ key: string; name: string }> }> = [
    { kind: 'hero', label: 'Герои', keys: c.prepare(`SELECT short_name AS key, localized_name AS name FROM heroes`).all() as Array<{ key: string; name: string }> },
    { kind: 'item', label: 'Предметы', keys: c.prepare(`SELECT key, name FROM items WHERE key NOT LIKE 'recipe_%'`).all() as Array<{ key: string; name: string }> },
    {
      kind: 'ability',
      label: 'Способности',
      keys: c.prepare(`SELECT a.key, MIN(a.name) AS name FROM hero_abilities ha JOIN abilities a ON a.key = ha.ability_key WHERE ha.kind = 'ability' GROUP BY a.key`).all() as Array<{
        key: string;
        name: string;
      }>,
    },
    {
      kind: 'econ',
      label: 'Косметика',
      keys: c.prepare(`SELECT image_inventory AS key, MIN(name_en) AS name FROM cosmetic_items WHERE image_inventory IS NOT NULL GROUP BY image_inventory`).all() as Array<{ key: string; name: string }>,
    },
  ];
  return {
    dotaPath: root,
    available: !!vpk,
    error: vpk ? null : lastError,
    coverage: sets.map((s) => {
      const missing = vpk ? s.keys.filter((k) => !gameIconPaths(s.kind, k.key).some((p) => vpk.has(p))) : s.keys;
      return { kind: s.kind, label: s.label, total: s.keys.length, found: s.keys.length - missing.length, missing: missing.slice(0, 20).map((m) => m.name) };
    }),
  };
}

/** Forget the detected folder and package so a newly chosen Dota folder is picked up. */
export function resetGamePackage(): void {
  pkg = null;
  resolvedRoot = null;
  lastError = null;
}
