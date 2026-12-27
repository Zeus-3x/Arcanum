import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { cards, catalogSnapshots, type Database, printings } from "@arcanum/db";
import { and, eq, inArray, sql } from "drizzle-orm";
import { scryfallCard, toRows } from "./scryfall-card.ts";
import { publish, publishedSnapshot } from "./snapshots.ts";

const BATCH = 1000;
/** Scryfall's catalog only grows, so a noticeably smaller file is probably damaged. */
const SMALLEST_SHARE = 0.98;
/** Arbitrary key for the PostgreSQL advisory lock. */
const IMPORT_LOCK = 7_301_001;

export interface CatalogFile {
  path: string;
  source: string;
  updatedAt: Date;
}

export type ImportResult =
  | {
      outcome: "published";
      snapshotId: string;
      cardCount: number;
      printingCount: number;
    }
  | { outcome: "unchanged"; snapshotId: string }
  | { outcome: "withdrawn"; snapshotId: string };

async function sha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

async function* readCards(path: string) {
  const file = createReadStream(path);
  const gunzip = createGunzip();
  const done = pipeline(file, gunzip);
  // The failure is rethrown below, once the lines have been read.
  done.catch(() => {});
  let line = 0;
  for await (const text of createInterface({
    input: gunzip,
    crlfDelay: Number.POSITIVE_INFINITY,
  })) {
    line++;
    if (!text.trim()) continue;
    try {
      yield toRows(scryfallCard.parse(JSON.parse(text)));
    } catch (error) {
      throw new Error(`Line ${line} is not a usable card`, { cause: error });
    }
  }
  await done;
}

/** Sends rows as one JSON value, which is much faster than a parameter per column. */
async function insertRows(
  db: Database,
  table: typeof cards | typeof printings,
  rows: object[],
) {
  if (rows.length === 0) return;
  const snakeCase = (key: string) =>
    key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  const json = JSON.stringify(
    rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [snakeCase(key), value]),
      ),
    ),
  );
  await db.execute(
    sql`insert into ${table} select * from jsonb_populate_recordset(null::${table}, ${json}::jsonb)`,
  );
}

async function load(db: Database, snapshotId: string, path: string) {
  const known = new Set<string>();
  let commanderLegalCount = 0;
  let printingCount = 0;
  let cardBatch: (typeof cards.$inferInsert)[] = [];
  let printingBatch: (typeof printings.$inferInsert)[] = [];
  // Reversible printings can appear before the card they belong to.
  const reversible: (typeof printings.$inferInsert)[] = [];

  const flush = async () => {
    await insertRows(db, cards, cardBatch);
    await insertRows(db, printings, printingBatch);
    printingCount += printingBatch.length;
    cardBatch = [];
    printingBatch = [];
  };

  for await (const { card, printing } of readCards(path)) {
    if (!card) {
      reversible.push({ snapshotId, ...printing });
      continue;
    }
    if (!known.has(card.oracleId)) {
      known.add(card.oracleId);
      cardBatch.push({ snapshotId, ...card });
      if (card.legalities.commander === "legal") commanderLegalCount++;
    }
    printingBatch.push({ snapshotId, ...printing });
    if (printingBatch.length >= BATCH) await flush();
  }
  await flush();
  printingBatch = reversible;
  await flush();
  await db.execute(sql`
    update ${cards} set released_at = first.released_at
    from (select oracle_id, min(released_at) as released_at from ${printings} where snapshot_id = ${snapshotId} group by oracle_id) first
    where ${cards.snapshotId} = ${snapshotId} and ${cards.oracleId} = first.oracle_id`);
  return { cardCount: known.size, printingCount, commanderLegalCount };
}

type Counts = Awaited<ReturnType<typeof load>>;

function assertPlausible(
  counts: Counts,
  previous: { [K in keyof Counts]: number | null } | undefined,
  minimumCards: number,
) {
  if (counts.cardCount < minimumCards) {
    throw new Error(
      `Only ${counts.cardCount} cards; expected at least ${minimumCards}`,
    );
  }
  for (const key of [
    "cardCount",
    "printingCount",
    "commanderLegalCount",
  ] as const) {
    const before = previous?.[key] ?? 0;
    if (counts[key] < before * SMALLEST_SHARE) {
      throw new Error(`${key} fell from ${before} to ${counts[key]}`);
    }
  }
}

async function runImport(
  db: Database,
  file: CatalogFile,
  minimumCards: number,
): Promise<ImportResult> {
  // Clean up after an import that was killed partway.
  const abandoned = await db
    .update(catalogSnapshots)
    .set({ status: "failed", error: "Import was interrupted" })
    .where(eq(catalogSnapshots.status, "staging"))
    .returning({ id: catalogSnapshots.id });
  for (const { id } of abandoned)
    await db.delete(cards).where(eq(cards.snapshotId, id));

  const hash = await sha256(file.path);
  const [seen] = await db
    .select()
    .from(catalogSnapshots)
    .where(
      and(
        eq(catalogSnapshots.sha256, hash),
        inArray(catalogSnapshots.status, ["published", "withdrawn"]),
      ),
    )
    .limit(1);
  if (seen)
    return {
      outcome: seen.status === "withdrawn" ? "withdrawn" : "unchanged",
      snapshotId: seen.id,
    };

  const previous = await publishedSnapshot(db);
  if (previous && file.updatedAt < previous.sourceUpdatedAt) {
    throw new Error(
      "This file is older than the published catalog. Use rollback to go back.",
    );
  }

  const [snapshot] = await db
    .insert(catalogSnapshots)
    .values({
      source: file.source,
      sourceUpdatedAt: file.updatedAt,
      sha256: hash,
    })
    .returning({ id: catalogSnapshots.id });
  if (!snapshot) throw new Error("Could not create a snapshot");

  try {
    const counts = await load(db, snapshot.id, file.path);
    await db
      .update(catalogSnapshots)
      .set(counts)
      .where(eq(catalogSnapshots.id, snapshot.id));
    assertPlausible(counts, previous, minimumCards);
    await publish(db, snapshot.id);
    return {
      outcome: "published",
      snapshotId: snapshot.id,
      cardCount: counts.cardCount,
      printingCount: counts.printingCount,
    };
  } catch (error) {
    await db
      .update(catalogSnapshots)
      .set({
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
      })
      .where(eq(catalogSnapshots.id, snapshot.id));
    await db.delete(cards).where(eq(cards.snapshotId, snapshot.id));
    throw error;
  }
}

/** Loads a Scryfall bulk file and publishes it if it passes every check. The current catalog stays live until then. */
export async function importCatalog(
  db: Database,
  file: CatalogFile,
  { minimumCards = 30_000 } = {},
): Promise<ImportResult> {
  const lock = await db.$client.connect();
  try {
    const { rows } = await lock.query(
      "select pg_try_advisory_lock($1) as locked",
      [IMPORT_LOCK],
    );
    if (!rows[0]?.locked) throw new Error("Another catalog import is running");
    try {
      const result = await runImport(db, file, minimumCards);
      if (result.outcome === "published")
        await db.execute(sql`analyze cards, printings`);
      return result;
    } finally {
      await lock.query("select pg_advisory_unlock($1)", [IMPORT_LOCK]);
    }
  } finally {
    lock.release();
  }
}
