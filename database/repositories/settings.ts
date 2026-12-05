import { eq, sql } from 'drizzle-orm';
import { DEFAULT_SETTINGS, settingsSchema, type AppSettings, type SettingsPatch } from '../../core/contracts/settings';
import type { AppDb } from '../client';
import { settings } from '../schema';

const KEY = 'app';

export function getSettings(db: AppDb): AppSettings {
  const row = db.select().from(settings).where(eq(settings.key, KEY)).get();
  if (!row) return DEFAULT_SETTINGS;
  const parsed = settingsSchema.safeParse(row.value);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export function updateSettings(db: AppDb, patch: SettingsPatch): AppSettings {
  const next = settingsSchema.parse({ ...getSettings(db), ...patch });
  db.insert(settings)
    .values({ key: KEY, value: next })
    .onConflictDoUpdate({ target: settings.key, set: { value: next, updatedAt: sql`(unixepoch())` } })
    .run();
  return next;
}

/** Small internal key/value state (not user-facing settings). */
export function getState<T>(db: AppDb, key: string): T | null {
  const row = db.select().from(settings).where(eq(settings.key, `state:${key}`)).get();
  return (row?.value as T) ?? null;
}

export function setState<T>(db: AppDb, key: string, value: T): void {
  db.insert(settings)
    .values({ key: `state:${key}`, value: value as object })
    .onConflictDoUpdate({ target: settings.key, set: { value: value as object, updatedAt: sql`(unixepoch())` } })
    .run();
}

export function deleteState(db: AppDb, key: string): void {
  db.delete(settings).where(eq(settings.key, `state:${key}`)).run();
}
