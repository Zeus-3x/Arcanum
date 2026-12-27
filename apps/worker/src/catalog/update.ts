import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "@arcanum/db";
import type { PgBoss } from "pg-boss";
import { downloadCatalog } from "./download.ts";
import { type ImportResult, importCatalog } from "./import.ts";
import { publishedSnapshot } from "./snapshots.ts";

/** Downloads and publishes the latest cards. Returns nothing if we already have them. */
export async function importLatest(
  db: Database,
): Promise<ImportResult | undefined> {
  const directory = await mkdtemp(join(tmpdir(), "catalog-"));
  try {
    const current = await publishedSnapshot(db);
    const file = await downloadCatalog(directory, current?.sourceUpdatedAt);
    return file ? await importCatalog(db, file) : undefined;
  } finally {
    await rm(directory, { recursive: true });
  }
}

export const CATALOG_UPDATE = "catalog-update";

/**
 * Updates the cards every day and whenever the worker starts, in case it was off at the usual time.
 * A failed update is retried, and the current catalog stays in use.
 */
export async function scheduleCatalogUpdates(
  boss: PgBoss,
  update: () => Promise<ImportResult | undefined>,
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
      const result = await update();
      console.log("Card update:", result?.outcome ?? "already up to date");
    } catch (error) {
      console.error("Card update failed", error);
      throw error;
    }
  });
  // Scryfall publishes new files around 22:00 UTC.
  await boss.schedule(CATALOG_UPDATE, "17 23 * * *", null, { tz: "UTC" });
  await boss.send(CATALOG_UPDATE);
}
