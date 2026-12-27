import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { cardRulings, rulings, rulingsUpdates } from "@arcanum/db";
import { createTestDatabase } from "@arcanum/db/testing";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { importRulings, rulingsDate } from "./rulings.ts";

const database = await createTestDatabase();
const { db } = database;
let directory: string;
let files = 0;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "rulings-test-"));
});
beforeEach(async () => {
  await db.delete(rulings);
  await db.delete(rulingsUpdates);
});
afterAll(async () => {
  await database.close();
  await rm(directory, { recursive: true });
});

const CARD = randomUUID();
const ruling = (comment: string, overrides = {}) => ({
  object: "ruling",
  oracle_id: CARD,
  source: "wotc",
  published_at: "2020-04-17",
  comment,
  ...overrides,
});
const many = (n: number) =>
  Array.from({ length: n }, (_, i) => ruling(`Ruling ${i}`));
async function save(content: Buffer) {
  const path = join(directory, `${files++}.jsonl.gz`);
  await writeFile(path, content);
  // Each file is a day newer than the last.
  return { path, updatedAt: new Date(Date.UTC(2026, 0, files)) };
}
const gzip = (list: unknown[]) =>
  gzipSync(list.map((item) => JSON.stringify(item)).join("\n"));
const run = (input: Awaited<ReturnType<typeof save>>) =>
  importRulings(db, input, { minimum: 1 });

it("shows a card's rulings newest first, once each, in their given order", async () => {
  const input = await save(
    gzip([
      ruling("First"),
      ruling("Second"),
      ruling("First"),
      ruling("Newer", { published_at: "2023-01-01", source: "scryfall" }),
      ruling("Another card", { oracle_id: randomUUID() }),
    ]),
  );
  expect(await run(input)).toEqual({ rulingCount: 4 });
  expect(await cardRulings(db, CARD)).toEqual([
    { source: "scryfall", publishedAt: "2023-01-01", comment: "Newer" },
    { source: "wotc", publishedAt: "2020-04-17", comment: "First" },
    { source: "wotc", publishedAt: "2020-04-17", comment: "Second" },
  ]);
  expect(await rulingsDate(db)).toEqual(input.updatedAt);
});

it("replaces the earlier rulings", async () => {
  await run(await save(gzip([ruling("Old")])));
  await run(await save(gzip([ruling("New")])));
  expect(await cardRulings(db, CARD)).toMatchObject([{ comment: "New" }]);
});

it.each([
  ["a broken line", () => save(gzip([...many(20), { comment: "No card" }]))],
  ["a truncated file", () => save(gzip(many(500)).subarray(0, 900))],
  ["far fewer rulings", () => save(gzip(many(3)))],
  [
    "an older file",
    async () => ({ ...(await save(gzip(many(20)))), updatedAt: new Date(0) }),
  ],
])("keeps the current rulings after %s", async (_, makeFile) => {
  const input = await save(gzip(many(20)));
  await run(input);
  await expect(run(await makeFile())).rejects.toThrow();
  expect(await db.$count(rulings)).toBe(20);
  expect(await rulingsDate(db)).toEqual(input.updatedAt);
});
