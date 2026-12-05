/**
 * Builds the Windows installer from release/win-unpacked with NSIS (makensis), without wine.
 * Also writes release/latest.yml so electron-updater can update installed copies.
 *
 *   npm run build && npx electron-builder --win dir --x64 && node scripts/make-installer.mjs
 * On Windows, `npm run dist:win` (electron-builder's own NSIS) does the same in one step.
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const src = path.join(root, 'release', 'win-unpacked');
const name = `DotaCompanion-Setup-${version}.exe`;
const out = path.join(root, 'release', name);
if (!fs.existsSync(path.join(src, 'Dota Companion.exe'))) throw new Error(`Missing ${src}. Run electron-builder --win dir first.`);

execFileSync(
  'makensis',
  [
    '-V2',
    `-DVERSION=${version}`,
    `-DSRC=${src}`,
    `-DOUTFILE=${out}`,
    `-DICON=${path.join(root, 'assets/icons/icon.ico')}`,
    path.join(root, 'build/installer.nsi'),
  ],
  { stdio: 'inherit' },
);

const buf = fs.readFileSync(out);
const sha512 = crypto.createHash('sha512').update(buf).digest('base64');
fs.writeFileSync(
  path.join(root, 'release', 'latest.yml'),
  `version: ${version}\nfiles:\n  - url: ${name}\n    sha512: ${sha512}\n    size: ${buf.length}\npath: ${name}\nsha512: ${sha512}\nreleaseDate: '${new Date().toISOString()}'\n`,
);
console.log(`${name}: ${(buf.length / 1024 / 1024).toFixed(1)} MB`);
