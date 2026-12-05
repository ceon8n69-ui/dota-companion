/**
 * Model keys: game model paths normalized so they can be matched against exported files.
 *   "models/heroes/Axe/axe.vmdl" -> "models/heroes/axe/axe"
 */
export function normalizeModelKey(path: string | null | undefined): string | null {
  if (!path) return null;
  const k = path
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\.(vmdl_c|vmdl|glb|gltf|fbx|obj)$/i, '')
    .toLowerCase()
    .trim();
  return k || null;
}

export const MODEL_EXTENSIONS = ['.glb', '.gltf'] as const;

export interface LibraryFile {
  relativePath: string; // relative to the library root, any separator
  sizeBytes: number;
}

/**
 * Match exported files to known model keys. A file matches when its normalized path ends with the key
 * (the chosen folder may be above or below "models/"), or — as a fallback — when its file name is unique
 * among the wanted keys.
 */
export function matchLibraryFiles(files: LibraryFile[], wantedKeys: Iterable<string>): Map<string, LibraryFile> {
  const wanted = [...new Set(wantedKeys)];
  const byBase = new Map<string, string[]>();
  for (const k of wanted) {
    const base = k.slice(k.lastIndexOf('/') + 1);
    byBase.set(base, [...(byBase.get(base) ?? []), k]);
  }
  const wantedSet = new Set(wanted);
  const result = new Map<string, LibraryFile>();
  const prefer = (key: string, f: LibraryFile) => {
    const prev = result.get(key);
    // Prefer .glb over .gltf (single file, no external textures to resolve)
    if (!prev || (prev.relativePath.toLowerCase().endsWith('.gltf') && f.relativePath.toLowerCase().endsWith('.glb'))) {
      result.set(key, f);
    }
  };

  for (const f of files) {
    const lower = f.relativePath.toLowerCase();
    if (!MODEL_EXTENSIONS.some((e) => lower.endsWith(e))) continue;
    const norm = normalizeModelKey(f.relativePath)!;
    const parts = norm.split('/');
    let matched = false;
    // suffix match: try "models/...", then progressively shorter suffixes that still start with "models/"
    for (let i = 0; i < parts.length; i++) {
      const suffix = parts.slice(i).join('/');
      const candidate = suffix.startsWith('models/') ? suffix : `models/${suffix}`;
      if (wantedSet.has(candidate)) {
        prefer(candidate, f);
        matched = true;
        break;
      }
    }
    if (!matched) {
      const keys = byBase.get(parts[parts.length - 1]);
      if (keys && keys.length === 1) prefer(keys[0], f);
    }
  }
  return result;
}
