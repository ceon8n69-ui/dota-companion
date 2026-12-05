/**
 * Builds the offline seed (resources/seed/bundle.json.gz) from upstream sources.
 * The app ingests it on first start, so it works without internet.
 *
 *   npm run seed:build
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildBundle, bundleStats } from '../core/patch-manager/build-bundle';

async function fetchText(url: string): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return await res.text();
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

async function main() {
  const t0 = Date.now();
  const bundle = await buildBundle(fetchText, (step, done, total) => console.log(`[${done}/${total}] ${step}`));
  const out = path.resolve(__dirname, '../resources/seed/bundle.json.gz');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, zlib.gzipSync(JSON.stringify(bundle), { level: 9 }));
  console.log('version', bundle.version, 'patch', bundle.patch);
  console.log(bundleStats(bundle));
  console.log(`size ${(fs.statSync(out).size / 1024 / 1024).toFixed(2)} MB, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
