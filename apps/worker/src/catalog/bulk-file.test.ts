import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, expect, it } from "vitest";
import { readBulkList } from "./bulk-file.ts";

let directory: string;
beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "bulk-test-"));
});
afterAll(() => rm(directory, { recursive: true }));

async function read(content: Buffer, list = "wanted") {
  const path = join(directory, "file.json.gz");
  await writeFile(path, content);
  const found: unknown[] = [];
  for await (const item of readBulkList(path, list, (value) => value))
    found.push(item);
  return found;
}

const items = [
  { text: 'a "quoted" \\ } ] wanted', list: [{ deep: [1, {}] }, []] },
  {},
  { emoji: "→é", more: "x".repeat(200_000) },
  { last: null },
];
const file = {
  date: "wanted",
  other: [{ not: "this" }],
  nested: { wanted: [{ not: "this" }] },
  wanted: items,
  after: [{ not: "this" }],
};

it("reads one list of a file, across its chunks", async () => {
  expect(await read(gzipSync(JSON.stringify(file)))).toEqual(items);
  expect(await read(gzipSync(JSON.stringify(file, null, 2)))).toEqual(items);
});

it.each([
  ["has no such list", gzipSync(JSON.stringify(file)), "missing"],
  ["ends early", gzipSync(JSON.stringify(file).slice(0, -5)), "wanted"],
  ["is cut off", gzipSync(JSON.stringify(file)).subarray(0, -20), "wanted"],
  ["is not compressed", Buffer.from(JSON.stringify(file)), "wanted"],
])("fails if the file %s", async (_, content, list) => {
  await expect(read(content, list)).rejects.toThrow();
});
