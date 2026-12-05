import { net, protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { IMAGE_CDN } from '../core/patch-manager/sources';
import { logger } from './logger';
import { modelSchemePrivileges } from './model-library';
import { paths } from './paths';

/**
 * dc-asset://<kind>/<key> — images from the Steam CDN, cached on disk for offline use.
 *   hero/<short_name>, item/<key>, ability/<key>, econ/<image_inventory path>, steam/<economy image hash>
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

function candidates(kind: string, key: string): string[] {
  switch (kind) {
    case 'hero':
      return [...IMAGE_CDN.hero(key)];
    case 'item':
      return [...IMAGE_CDN.item(key)];
    case 'ability':
      return [...IMAGE_CDN.ability(key)];
    case 'econ':
      return [...IMAGE_CDN.econ(key)];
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

export function registerAssetProtocol(): void {
  protocol.handle(ASSET_SCHEME, async (request) => {
    const url = new URL(request.url);
    const kind = url.hostname;
    const key = safeKey(url.pathname);
    if (!key) return new Response('bad request', { status: 400 });

    const file = path.join(paths.assetCache(), kind, `${key}.png`);
    try {
      const data = await fs.promises.readFile(file);
      return new Response(data, { headers: { 'content-type': 'image/png', 'cache-control': 'max-age=31536000' } });
    } catch {
      /* not cached yet */
    }

    const cacheKey = `${kind}/${key}`;
    const failedAt = failed.get(cacheKey);
    if (failedAt && Date.now() - failedAt < RETRY_AFTER_MS) return new Response('not found', { status: 404 });

    for (const remote of candidates(kind, key)) {
      try {
        const res = await net.fetch(remote);
        const type = res.headers.get('content-type') ?? '';
        if (!res.ok || !type.startsWith('image/')) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        await fs.promises.mkdir(path.dirname(file), { recursive: true });
        await fs.promises.writeFile(file, buf);
        return new Response(buf, { headers: { 'content-type': type } });
      } catch {
        /* offline or blocked — try next */
      }
    }
    failed.set(cacheKey, Date.now());
    if (failed.size === 1) logger.warn(`Image not available (offline or missing upstream): ${cacheKey}`);
    return new Response('not found', { status: 404 });
  });
}
