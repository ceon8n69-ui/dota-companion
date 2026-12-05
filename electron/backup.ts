import fs from 'node:fs';
import path from 'node:path';
import { backupDatabase, type AppDb } from '../database/client';
import { logger } from './logger';
import { paths } from './paths';

const KEEP = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Daily automatic backup of the local database; keeps the last 7 copies. */
export async function autoBackup(db: AppDb): Promise<void> {
  const dir = paths.backups();
  fs.mkdirSync(dir, { recursive: true });
  const autos = fs
    .readdirSync(dir)
    .filter((f) => /^auto-.*\.sqlite$/.test(f))
    .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  if (autos[0] && Date.now() - autos[0].t < DAY_MS) return;
  const target = path.join(dir, `auto-${new Date().toISOString().slice(0, 10)}.sqlite`);
  try {
    await backupDatabase(db, target);
    logger.info(`Automatic backup: ${target}`);
    for (const old of [{ f: path.basename(target), t: Date.now() }, ...autos].slice(KEEP)) {
      fs.rmSync(path.join(dir, old.f), { force: true });
    }
  } catch (e) {
    logger.warn('Automatic backup failed', e);
  }
}
