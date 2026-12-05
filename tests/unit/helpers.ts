import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { openDatabase, type AppDb } from '../../database/client';
import type { DataBundle } from '../../core/patch-manager/types';

export const MIGRATIONS = path.resolve(__dirname, '../../database/migrations');
export const SEED = path.resolve(__dirname, '../../resources/seed/bundle.json.gz');

let cached: DataBundle | null = null;
export function loadSeed(): DataBundle {
  cached ??= JSON.parse(zlib.gunzipSync(fs.readFileSync(SEED)).toString('utf8')) as DataBundle;
  return cached;
}

export function tempDbFile(): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dc-db-')), 'test.sqlite');
}

export function openTempDb(file = tempDbFile()): AppDb {
  return openDatabase({ file, migrationsFolder: MIGRATIONS });
}
