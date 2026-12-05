import { eq } from 'drizzle-orm';
import { bundleStats } from '../../core/patch-manager/build-bundle';
import type { DataBundle } from '../../core/patch-manager/types';
import type { AppDb } from '../client';
import * as s from '../schema';

const CHUNK = 500;

function chunked<T>(rows: T[], fn: (part: T[]) => void) {
  for (let i = 0; i < rows.length; i += CHUNK) fn(rows.slice(i, i + CHUNK));
}

/**
 * Replace all game-data tables with the bundle contents in one transaction.
 * User data (sets, favorites, inventory, settings, recent views) is never touched.
 */
export function ingestBundle(db: AppDb, bundle: DataBundle, origin: 'seed' | 'online'): void {
  const v = bundle.version;
  db.transaction((tx) => {
    for (const t of [
      s.patches,
      s.heroes,
      s.items,
      s.abilities,
      s.heroAbilities,
      s.cosmeticItems,
      s.cosmeticSlots,
      s.cosmeticCompatibility,
      s.cosmeticOfficialSets,
    ]) {
      tx.delete(t).run();
    }
    chunked(bundle.patches, (p) => tx.insert(s.patches).values(p.map((r) => ({ ...r, dataVersion: v }))).run());
    chunked(bundle.heroes, (p) => tx.insert(s.heroes).values(p.map((r) => ({ ...r, dataVersion: v }))).run());
    chunked(bundle.items, (p) => tx.insert(s.items).values(p.map((r) => ({ ...r, dataVersion: v }))).run());
    chunked(bundle.abilities, (p) => tx.insert(s.abilities).values(p.map((r) => ({ ...r, dataVersion: v }))).run());
    chunked(bundle.heroAbilities, (p) => tx.insert(s.heroAbilities).values(p).onConflictDoNothing().run());
    chunked(bundle.cosmetics, (p) => tx.insert(s.cosmeticItems).values(p.map((r) => ({ ...r, dataVersion: v }))).run());
    chunked(bundle.slots, (p) =>
      tx.insert(s.cosmeticSlots).values(p.map((r) => ({ ...r, dataVersion: v }))).onConflictDoNothing().run(),
    );
    chunked(bundle.compatibility, (p) =>
      tx.insert(s.cosmeticCompatibility).values(p.map((r) => ({ ...r, dataVersion: v }))).run(),
    );
    chunked(bundle.officialSets, (p) =>
      tx.insert(s.cosmeticOfficialSets).values(p.map((r) => ({ ...r, dataVersion: v }))).onConflictDoNothing().run(),
    );

    for (const src of bundle.sources) {
      tx.insert(s.dataSources)
        .values({ id: src.id, url: src.url, contentHash: src.contentHash, fetchedAt: Math.floor(Date.parse(bundle.generatedAt) / 1000) })
        .onConflictDoUpdate({
          target: s.dataSources.id,
          set: { url: src.url, contentHash: src.contentHash, fetchedAt: Math.floor(Date.parse(bundle.generatedAt) / 1000) },
        })
        .run();
    }

    tx.update(s.dataVersions).set({ isCurrent: false }).run();
    tx.insert(s.dataVersions)
      .values({ version: v, patch: bundle.patch, origin, isCurrent: true, stats: bundleStats(bundle) })
      .onConflictDoUpdate({ target: s.dataVersions.version, set: { isCurrent: true, origin, stats: bundleStats(bundle) } })
      .run();
  });
}

export function currentDataVersion(db: AppDb) {
  return db.select().from(s.dataVersions).where(eq(s.dataVersions.isCurrent, true)).get() ?? null;
}
