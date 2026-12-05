import { BrowserWindow, dialog, protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { ModelImportResult } from '../core/contracts/api';
import { matchLibraryFiles, MODEL_EXTENSIONS, type LibraryFile } from '../core/model-library/keys';
import type { AppDb } from '../database/client';
import { getModelAsset, knownModelKeys, modelLibraryStatus, replaceModelLibrary } from '../database/repositories/models';
import { updateSettings } from '../database/repositories/settings';
import { logger } from './logger';

export const MODEL_SCHEME = 'dc-model';
const MAX_FILES = 100_000;
const MAX_DEPTH = 14;

export function modelSchemePrivileges() {
  return { scheme: MODEL_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } };
}

async function walk(root: string): Promise<LibraryFile[]> {
  const out: LibraryFile[] = [];
  const stack: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  while (stack.length && out.length < MAX_FILES) {
    const { dir, depth } = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < MAX_DEPTH && e.name !== 'node_modules' && !e.name.startsWith('.')) stack.push({ dir: full, depth: depth + 1 });
      } else if (e.isFile() && MODEL_EXTENSIONS.some((x) => e.name.toLowerCase().endsWith(x))) {
        const st = await fs.promises.stat(full);
        out.push({ relativePath: path.relative(root, full), sizeBytes: st.size });
      }
    }
  }
  return out;
}

/** Index a folder of exported glTF/GLB models. Files are not copied; the app reads them in place. */
export async function importModelFolder(db: AppDb, folder?: string): Promise<ModelImportResult | null> {
  let root = folder;
  if (!root) {
    const win = BrowserWindow.getFocusedWindow();
    const res = await dialog.showOpenDialog(win!, {
      title: 'Папка с экспортированными моделями (glTF/GLB)',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    root = res.filePaths[0];
  }
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`Папка не найдена: ${root}`);
  const t0 = Date.now();
  const files = await walk(root);
  const matches = matchLibraryFiles(files, knownModelKeys(db));
  replaceModelLibrary(db, root, matches, (r, rel) => path.join(r, rel));
  updateSettings(db, { modelLibraryPath: root });
  logger.info(`Model library indexed: ${files.length} files scanned, ${matches.size} matched in ${Date.now() - t0} ms`, { root });
  return { ...modelLibraryStatus(db, root), scannedFiles: files.length, matchedFiles: matches.size };
}

const MIME: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ktx2': 'image/ktx2',
};

/**
 * dc-model://asset/<id>/<file name>[/...relative resources]
 * Serves an indexed model and the textures/buffers next to it, never anything outside its folder.
 */
export function registerModelProtocol(db: AppDb): void {
  protocol.handle(MODEL_SCHEME, async (request) => {
    const url = new URL(request.url);
    const [, idStr, ...rest] = decodeURIComponent(url.pathname).split('/');
    const asset = url.hostname === 'asset' ? getModelAsset(db, Number(idStr)) : null;
    if (!asset || rest.length === 0) return new Response('not found', { status: 404 });
    const baseDir = path.dirname(asset.localPath);
    const isMain = rest.length === 1 && rest[0] === path.basename(asset.localPath);
    const target = isMain ? asset.localPath : path.resolve(baseDir, ...rest);
    if (!target.startsWith(baseDir + path.sep) && target !== asset.localPath) return new Response('forbidden', { status: 403 });
    try {
      const data = await fs.promises.readFile(target);
      return new Response(data, { headers: { 'content-type': MIME[path.extname(target).toLowerCase()] ?? 'application/octet-stream' } });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}

export function modelUrl(assetId: number, localPath: string): string {
  return `${MODEL_SCHEME}://asset/${assetId}/${encodeURIComponent(path.basename(localPath))}`;
}
