import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { cards, catalogSnapshots, printings } from "@arcanum/db";
import { createTestDatabase } from "@arcanum/db/testing";
import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { rawCard, reversibleOf } from "./fixtures.ts";
import { importCatalog } from "./import.ts";
import { publishedSnapshot, rollback } from "./snapshots.ts";

const database = await createTestDatabase();
const { db } = database;
let directory: string;
let files = 0;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "catalog-test-"));
});
beforeEach(async () => {
  await db.delete(catalogSnapshots);
});
afterAll(async () => {
  await database.close();
  await rm(directory, { recursive: true });
});

async function save(content: Buffer) {
  const path = join(directory, `${files++}.jsonl.gz`);
  await writeFile(path, content);
  // Each file is a day newer than the last.
  return {
    path,
    source: "test",
    updatedAt: new Date(Date.UTC(2026, 0, files)),
  };
}
const gzip = (list: unknown[]) =>
  gzipSync(list.map((card) => JSON.stringify(card)).join("\n"));
const file = (list: unknown[]) => save(gzip(list));
const bears = (n: number) => Array.from({ length: n }, () => rawCard());
const run = (input: Awaited<ReturnType<typeof save>>) =>
  importCatalog(db, input, { minimumCards: 1 });
const rowCount = async (table: typeof cards | typeof printings) =>
  (await db.select({ n: count() }).from(table))[0]?.n;

it("publishes cards once and every printing, in any order", async () => {
  const bear = rawCard();
  const reprint = { ...bear, id: rawCard().id, collector_number: "2" };
  const result = await run(
    await file([reversibleOf(bear), bear, reprint, ...bears(1100)]),
  );
  expect(result).toMatchObject({
    outcome: "published",
    cardCount: 1101,
    printingCount: 1103,
  });
  expect(await rowCount(cards)).toBe(1101);
  expect(await rowCount(printings)).toBe(1103);
});

it("records when a card first came out, whatever the order of its printings", async () => {
  const bear = rawCard({ released_at: "2027-06-01" });
  const earlier = {
    ...bear,
    id: rawCard().id,
    collector_number: "2",
    released_at: "2020-05-05",
  };
  await run(await file([bear, earlier]));
  expect(await db.select({ releasedAt: cards.releasedAt }).from(cards)).toEqual(
    [{ releasedAt: "2020-05-05" }],
  );
});

it("skips a file that is already published", async () => {
  const input = await file(bears(2));
  await run(input);
  expect(await run(input)).toMatchObject({ outcome: "unchanged" });
});

it.each([
  ["a broken card", () => file([...bears(5), { name: "Broken" }])],
  ["a truncated file", () => save(gzip(bears(200)).subarray(0, 5000))],
  ["far fewer cards", () => file(bears(3))],
  [
    "a duplicate printing",
    () => {
      const bear = rawCard();
      return file([...bears(10), bear, bear]);
    },
  ],
])("keeps the current catalog after %s", async (_, makeFile) => {
  await run(await file(bears(10)));
  const before = await publishedSnapshot(db);
  await expect(run(await makeFile())).rejects.toThrow();
  expect(await publishedSnapshot(db)).toEqual(before);
  expect(await rowCount(cards)).toBe(10);
  const failed = await db
    .select()
    .from(catalogSnapshots)
    .where(eq(catalogSnapshots.status, "failed"));
  expect(failed).toHaveLength(1);
  expect(failed[0]?.error).toBeTruthy();
});

it("rejects a file older than the published catalog", async () => {
  const older = await file(bears(2));
  await run(await file(bears(2)));
  await expect(run(older)).rejects.toThrow("older");
});

it("rolls back, and does not import the withdrawn file again", async () => {
  const first = await run(await file(bears(2)));
  const bad = await file(bears(3));
  await run(bad);
  expect(await rollback(db)).toBe(first.snapshotId);
  expect((await publishedSnapshot(db))?.id).toBe(first.snapshotId);
  expect(await run(bad)).toMatchObject({ outcome: "withdrawn" });
  await expect(rollback(db)).rejects.toThrow("no earlier catalog");
});

it("keeps only one earlier catalog", async () => {
  for (let i = 0; i < 3; i++) await run(await file(bears(2)));
  expect(await rowCount(cards)).toBe(4);
  const statuses = (
    await db
      .select()
      .from(catalogSnapshots)
      .orderBy(catalogSnapshots.sourceUpdatedAt)
  ).map((s) => s.status);
  expect(statuses).toEqual(["removed", "retired", "published"]);
});

it("runs one import at a time", async () => {
  const inputs = await Promise.all([file(bears(50)), file(bears(50))]);
  const results = await Promise.allSettled(inputs.map(run));
  expect(results.map((r) => r.status).sort()).toEqual([
    "fulfilled",
    "rejected",
  ]);
});

it("cleans up an interrupted import", async () => {
  await db
    .insert(catalogSnapshots)
    .values({ source: "test", sourceUpdatedAt: new Date(0), sha256: "x" });
  await run(await file(bears(2)));
  const [old] = await db
    .select()
    .from(catalogSnapshots)
    .where(eq(catalogSnapshots.sha256, "x"));
  expect(old).toMatchObject({
    status: "failed",
    error: "Import was interrupted",
  });
});

it("allows only one published snapshot", async () => {
  const row = {
    source: "test",
    sourceUpdatedAt: new Date(),
    sha256: "x",
    status: "published" as const,
  };
  await db.insert(catalogSnapshots).values(row);
  await expect(db.insert(catalogSnapshots).values(row)).rejects.toMatchObject({
    cause: { constraint: "one_published_snapshot" },
  });
});
