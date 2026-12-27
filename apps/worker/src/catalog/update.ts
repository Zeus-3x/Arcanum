import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "@arcanum/db";
import type { PgBoss } from "pg-boss";
import { cardTagsDate, importCardTags } from "./card-tags.ts";
import { combosDate, importCombos } from "./combos.ts";
import { downloadBulkFile, downloadCombos } from "./download.ts";
import { type CatalogFile, importCatalog } from "./import.ts";
import { importRulings, rulingsDate } from "./rulings.ts";
import { publishedSnapshot } from "./snapshots.ts";

async function withDownload<T>(
  download: (directory: string) => Promise<CatalogFile | undefined>,
  use: (file: CatalogFile) => Promise<T>,
): Promise<T | "already up to date"> {
  const directory = await mkdtemp(join(tmpdir(), "catalog-"));
  try {
    const file = await download(directory);
    return file ? await use(file) : "already up to date";
  } finally {
    await rm(directory, { recursive: true });
  }
}

const updateCards = async (db: Database) => {
  const since = (await publishedSnapshot(db))?.sourceUpdatedAt;
  return withDownload(
    (directory) => downloadBulkFile("default-cards", directory, since),
    (file) => importCatalog(db, file),
  );
};
const updateRulings = async (db: Database) => {
  const since = await rulingsDate(db);
  return withDownload(
    (directory) => downloadBulkFile("rulings", directory, since),
    (file) => importRulings(db, file),
  );
};
const updateCardTags = async (db: Database) => {
  const since = await cardTagsDate(db);
  return withDownload(
    (directory) => downloadBulkFile("oracle-tags", directory, since),
    (file) => importCardTags(db, file),
  );
};
const updateCombos = async (db: Database) => {
  const since = await combosDate(db);
  return withDownload(
    (directory) => downloadCombos(directory, since),
    (file) => importCombos(db, file),
  );
};

/** Tries every part even if one fails, then throws what went wrong. */
export async function runAll(
  parts: Record<string, () => Promise<unknown>>,
): Promise<Record<string, unknown>> {
  const results: Record<string, unknown> = {};
  const errors: Error[] = [];
  for (const [name, run] of Object.entries(parts)) {
    try {
      results[name] = await run();
    } catch (cause) {
      errors.push(new Error(`Updating ${name} failed`, { cause }));
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, "Update failed");
  return results;
}

/** Downloads the latest cards, rulings, tags and combos, skipping what we already have. */
export const importLatest = (db: Database) =>
  runAll({
    cards: () => updateCards(db),
    rulings: () => updateRulings(db),
    tags: () => updateCardTags(db),
    combos: () => updateCombos(db),
  });

export const CATALOG_UPDATE = "catalog-update";

/**
 * Updates cards, rulings, tags and combos every day and whenever the worker starts, in case it was off at the usual time.
 * A failed update is retried, and the current catalog stays in use.
 */
export async function scheduleCatalogUpdates(
  boss: PgBoss,
  update: () => Promise<unknown>,
  retryDelay = 600,
): Promise<void> {
  await boss.createQueue(CATALOG_UPDATE, {
    // Never more than one waiting or running.
    policy: "exclusive",
    retryLimit: 3,
    retryDelay,
    retryBackoff: true,
    expireInSeconds: 30 * 60,
  });
  await boss.work(CATALOG_UPDATE, async () => {
    try {
      console.log("Card update:", await update());
    } catch (error) {
      console.error("Card update failed", error);
      throw error;
    }
  });
  // Scryfall publishes new files around 22:00 UTC.
  await boss.schedule(CATALOG_UPDATE, "17 23 * * *", null, { tz: "UTC" });
  await boss.send(CATALOG_UPDATE);
}
