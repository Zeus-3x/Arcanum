import { type Database, rulings, rulingsUpdates } from "@arcanum/db";
import { max, sql } from "drizzle-orm";
import { z } from "zod";
import { insertRows, readBulkFile } from "./bulk-file.ts";
import type { CatalogFile } from "./import.ts";

const BATCH = 5000;
/** Rulings are sometimes withdrawn, but a much smaller file is probably damaged. */
const SMALLEST_SHARE = 0.9;
/** Arbitrary key for the PostgreSQL advisory lock. */
const RULINGS_LOCK = 7_301_002;

const scryfallRuling = z.object({
  oracle_id: z.guid(),
  source: z.string().min(1),
  published_at: z.iso.date(),
  comment: z.string().min(1),
});

export async function rulingsDate(
  db: Pick<Database, "select">,
): Promise<Date | undefined> {
  const [row] = await db
    .select({ date: max(rulingsUpdates.sourceUpdatedAt) })
    .from(rulingsUpdates);
  return row?.date ?? undefined;
}

/** Replaces every ruling at once. If anything is wrong with the file, the current rulings stay. */
export async function importRulings(
  db: Database,
  file: Pick<CatalogFile, "path" | "updatedAt">,
  { minimum = 50_000 } = {},
): Promise<{ rulingCount: number }> {
  const seen = new Set<string>();
  const positions = new Map<string, number>();
  const rows: (typeof rulings.$inferInsert)[] = [];
  for await (const ruling of readBulkFile(file.path, (value) =>
    scryfallRuling.parse(value),
  )) {
    const { oracle_id: oracleId, source, published_at, comment } = ruling;
    // Scryfall repeats a few.
    const key = JSON.stringify([oracleId, published_at, comment]);
    if (seen.has(key)) continue;
    seen.add(key);
    const position = positions.get(oracleId) ?? 0;
    positions.set(oracleId, position + 1);
    rows.push({
      oracleId,
      position,
      source,
      publishedAt: published_at,
      comment,
    });
  }
  if (rows.length < minimum)
    throw new Error(
      `Only ${rows.length} rulings; expected at least ${minimum}`,
    );

  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${RULINGS_LOCK})`);
    const current = await rulingsDate(tx);
    if (current && file.updatedAt < current)
      throw new Error("This file is older than the current rulings");
    const before = await tx.$count(rulings);
    if (rows.length < before * SMALLEST_SHARE)
      throw new Error(`Rulings fell from ${before} to ${rows.length}`);
    await tx.delete(rulings);
    for (let start = 0; start < rows.length; start += BATCH)
      await insertRows(tx, rulings, rows.slice(start, start + BATCH));
    await tx
      .insert(rulingsUpdates)
      .values({ sourceUpdatedAt: file.updatedAt, rulingCount: rows.length })
      .onConflictDoNothing();
  });
  return { rulingCount: rows.length };
}
