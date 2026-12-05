import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema';

export type AppDb = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

export interface OpenDbOptions {
  file: string; // path or ':memory:'
  migrationsFolder: string;
}

export function openDatabase({ file, migrationsFolder }: OpenDbOptions): AppDb {
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('synchronous = NORMAL');
  const db = drizzle(sqlite, { schema }) as AppDb;
  migrate(db, { migrationsFolder });
  return db;
}

export function closeDatabase(db: AppDb): void {
  db.$client.close();
}

/** Consistent online backup of the database file. */
export async function backupDatabase(db: AppDb, destination: string): Promise<void> {
  await db.$client.backup(destination);
}
