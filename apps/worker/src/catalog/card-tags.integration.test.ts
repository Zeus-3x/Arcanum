import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { TAGS_IN_USE } from "@arcanum/core";
import {
  cardTags,
  cardTagsUpdates,
  findCardTags,
  hasCardTags,
} from "@arcanum/db";
import { createTestDatabase } from "@arcanum/db/testing";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { cardTagsDate, importCardTags } from "./card-tags.ts";

const database = await createTestDatabase();
const { db } = database;
let directory: string;
let files = 0;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "tags-test-"));
});
beforeEach(async () => {
  await db.delete(cardTags);
  await db.delete(cardTagsUpdates);
});
afterAll(async () => {
  await database.close();
  await rm(directory, { recursive: true });
});

const tag = (slug: string, cards: string[] = [], parents: string[] = []) => ({
  object: "tag",
  id: randomUUID(),
  slug,
  parent_ids: parents,
  taggings: cards.map((oracle_id) => ({ oracle_id, weight: "median" })),
});
const needed = () => TAGS_IN_USE.map((slug) => tag(slug));
const ids = (n: number) => Array.from({ length: n }, () => randomUUID());
async function save(content: Buffer) {
  const path = join(directory, `${files++}.jsonl.gz`);
  await writeFile(path, content);
  // Each file is a day newer than the last.
  return { path, updatedAt: new Date(Date.UTC(2026, 0, files)) };
}
const gzip = (list: unknown[]) =>
  gzipSync(list.map((item) => JSON.stringify(item)).join("\n"));
const run = (input: Awaited<ReturnType<typeof save>>) =>
  importCardTags(db, input, { minimum: 1 });

it("gives each card its tags and their parents, even in a loop", async () => {
  const [rock = "", bear = ""] = ids(2);
  const mana = tag("mana");
  const rocks = tag("two-mana-rock", [rock], [mana.id]);
  mana.parent_ids = [rocks.id];
  expect(await hasCardTags(db)).toBe(false);
  const input = await save(
    gzip([...needed(), mana, rocks, tag("bear", [bear, rock])]),
  );
  expect(await run(input)).toEqual({ cardCount: 2 });
  expect(await findCardTags(db, [rock, bear, randomUUID()])).toEqual(
    new Map([
      [rock, ["bear", "mana", "two-mana-rock"]],
      [bear, ["bear"]],
    ]),
  );
  expect(await hasCardTags(db)).toBe(true);
  expect(await cardTagsDate(db)).toEqual(input.updatedAt);
});

it.each([
  [
    "a tag we use disappears",
    () => save(gzip([...needed().slice(1), tag("bear", ids(20))])),
  ],
  [
    "a line is broken",
    () => save(gzip([...needed(), tag("bear", ids(20)), { slug: "x" }])),
  ],
  [
    "far fewer cards have tags",
    () => save(gzip([...needed(), tag("bear", ids(3))])),
  ],
  [
    "the file is older",
    async () => ({
      ...(await save(gzip([...needed(), tag("bear", ids(20))]))),
      updatedAt: new Date(0),
    }),
  ],
])("keeps the current tags when %s", async (_, makeFile) => {
  const input = await save(gzip([...needed(), tag("bear", ids(20))]));
  await run(input);
  await expect(run(await makeFile())).rejects.toThrow();
  expect(await db.$count(cardTags)).toBe(20);
  expect(await cardTagsDate(db)).toEqual(input.updatedAt);
});
