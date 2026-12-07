import { net, protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { IMAGE_CDN } from '../core/patch-manager/sources';
import type { AppDb } from '../database/client';
import { iconFromGame } from './game-icons';
import { logger } from './logger';
import { modelSchemePrivileges } from './model-library';
import { paths } from './paths';

/**
 * dc-asset://<kind>/<key> — icons cached on disk for offline use.
 *   hero/<short_name>, item/<key>, ability/<key>: Steam CDN, then the installed game files.
 *   econ/<image_inventory path>: the installed game files (cosmetic icons are not on a public CDN).
 *   steam/<economy image hash>: Steam Community image CDN (inventory items).
 */
export const ASSET_SCHEME = 'dc-asset';

export function registerAssetSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: ASSET_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
    modelSchemePrivileges(),
  ]);
}

const failed = new Map<string, number>(); // url key -> timestamp of failure
const RETRY_AFTER_MS = 10 * 60 * 1000;
const EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const extOf = (mime: string) => Object.entries(EXT).find(([, m]) => m === mime)?.[0] ?? 'png';

function cdnCandidates(kind: string, key: string): string[] {
  switch (kind) {
    case 'hero':
      return [...IMAGE_CDN.hero(key)];
    case 'item':
      return [...IMAGE_CDN.item(key)];
    case 'ability':
      return [...IMAGE_CDN.ability(key)];
    case 'steam':
      return [`https://community.cloudflare.steamstatic.com/economy/image/${key}/256fx256f`];
    default:
      return [];
  }
}

function safeKey(key: string): string | null {
  const k = decodeURIComponent(key).replace(/^\/+/, '');
  if (!k || k.includes('..') || !/^[\w\-./]+$/.test(k)) return null;
  return k;
}

async function readCached(base: string): Promise<{ data: Buffer; type: string } | null> {
  for (const [ext, type] of Object.entries(EXT)) {
    try {
      return { data: await fs.promises.readFile(`${base}.${ext}`), type };
    } catch {
      /* try next extension */
    }
  }
  return null;
}

async function writeCached(base: string, data: Buffer, type: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(base), { recursive: true });
  await fs.promises.writeFile(`${base}.${extOf(type)}`, data);
}

async function fromCdn(kind: string, key: string): Promise<{ data: Buffer; type: string } | null> {
  for (const remote of cdnCandidates(kind, key)) {
    try {
      const res = await net.fetch(remote);
      const type = res.headers.get('content-type') ?? '';
      if (!res.ok || !type.startsWith('image/')) continue;
      return { data: Buffer.from(await res.arrayBuffer()), type: type.split(';')[0] };
    } catch {
      /* offline or blocked — try next */
    }
  }
  return null;
}

export function clearFailedAssets(): void {
  failed.clear();
}

export function registerAssetProtocol(db: AppDb): void {
  protocol.handle(ASSET_SCHEME, async (request) => {
    const url = new URL(request.url);
    const kind = url.hostname;
    const key = safeKey(url.pathname);
    if (!key) return new Response('bad request', { status: 400 });

    const base = path.join(paths.assetCache(), kind, key);
    const cached = await readCached(base);
    if (cached) return new Response(new Uint8Array(cached.data), { headers: { 'content-type': cached.type, 'cache-control': 'max-age=31536000' } });

    const cacheKey = `${kind}/${key}`;
    const failedAt = failed.get(cacheKey);
    if (failedAt && Date.now() - failedAt < RETRY_AFTER_MS) return new Response('not found', { status: 404 });

    let found: { data: Buffer; type: string } | null = kind === 'econ' ? null : await fromCdn(kind, key);
    if (!found && kind !== 'steam') {
      const img = await iconFromGame(db, kind, key).catch(() => null);
      if (img) found = { data: img.data, type: img.mime };
    }
    if (found) {
      await writeCached(base, found.data, found.type).catch((e) => logger.warn(`Icon cache write failed: ${cacheKey}`, e));
      return new Response(new Uint8Array(found.data), { headers: { 'content-type': found.type } });
    }
    failed.set(cacheKey, Date.now());
    if (failed.size <= 20) logger.warn(`Image not available: ${cacheKey}`);
    return new Response('not found', { status: 404 });
  });
}
