import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import {
  combos,
  combosNear,
  combosToPlan,
  combosUpdates,
  findCombos,
  hasCombos,
  twoCardCombos,
} from "@arcanum/db";
import { createTestDatabase } from "@arcanum/db/testing";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { combosDate, importCombos } from "./combos.ts";

const database = await createTestDatabase();
const { db } = database;
let directory: string;
let files = 0;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "combos-test-"));
});
beforeEach(async () => {
  await db.delete(combos);
  await db.delete(combosUpdates);
});
afterAll(async () => {
  await database.close();
  await rm(directory, { recursive: true });
});

const [A, B, C, D] = Array.from({ length: 4 }, () => randomUUID()) as [
  string,
  string,
  string,
  string,
];
const use = (oracleId: string, more = {}) => ({
  card: { oracleId, name: "Card" },
  quantity: 1,
  mustBeCommander: false,
  ...more,
});
const feature = (name: string, status = "S") => ({ feature: { name, status } });
const variant = (id: string, uses: object[], more = {}) => ({
  id,
  status: "OK",
  spoiler: false,
  legalities: { commander: true },
  uses,
  requires: [],
  produces: [feature("Infinite deaths", "H"), feature("Infinite mana")],
  identity: "BG",
  manaNeeded: "{2}",
  easyPrerequisites: "Have both.",
  notablePrerequisites: "",
  description: "Do it.\nRepeat.",
  popularity: 5,
  ...more,
});
async function save(variants: unknown[]) {
  const path = join(directory, `${files++}.json.gz`);
  await writeFile(path, gzipSync(JSON.stringify({ variants, aliases: [{}] })));
  // Each file is a day newer than the last.
  return { path, updatedAt: new Date(Date.UTC(2026, 0, files)) };
}
const run = (input: Awaited<ReturnType<typeof save>>) =>
  importCombos(db, input, { minimum: 1 });

it("keeps what we use of each combo and leaves out the unusable ones", async () => {
  expect(await hasCombos(db)).toBe(false);
  const input = await save([
    variant("1-2", [use(A), use(B)]),
    variant("3", [use(A), use(B)], {
      status: "E",
      manaNeeded: null,
      easyPrerequisites: null,
      notablePrerequisites: null,
      description: null,
    }),
    variant("4", [use(A), use(B)], { spoiler: true }),
    variant("5", [use(A), use(B)], { legalities: { commander: false } }),
    variant("6", [use(A, { quantity: 2 }), use(B)]),
  ]);
  expect(await run(input)).toEqual({ comboCount: 1 });
  expect(await hasCombos(db)).toBe(true);
  expect(await combosDate(db)).toEqual(input.updatedAt);
  expect((await findCombos(db, ["1-2", "3"])).get("1-2")).toEqual({
    id: "1-2",
    cards: [A, B],
    commanders: [],
    needs: [],
    identity: "BG",
    results: ["Infinite mana"],
    mana: "{2}",
    prerequisites: "Have both.",
    steps: "Do it.\nRepeat.",
  });
});

it("finds combos that need at most one more card, in the right colors", async () => {
  const haste = [{ template: { name: "Haste Enabler" } }];
  await run(
    await save([
      variant("1", [use(A), use(B)]),
      variant("2", [use(A), use(C)], { requires: haste }),
      variant("3", [use(A), use(C), use(D)]),
      variant("4", [use(A), use(C)], { identity: "U" }),
      variant("5", [use(A, { mustBeCommander: true }), use(C)]),
      variant("6", [use(B), use(C)], { identity: "C" }),
    ]),
  );
  const near = async (commanders: string[]) =>
    (await combosNear(db, [A, B], commanders, ["B", "G"])).map(({ id }) => id);
  expect(await near([B])).toEqual(["1", "2", "6"]);
  expect(await near([A])).toEqual(["1", "2", "5", "6"]);
  expect(await twoCardCombos(db, [A, B])).toEqual([[A, B]]);
  expect(await twoCardCombos(db)).toHaveLength(4);
  const toPlan = async (commander: string) =>
    (await combosToPlan(db, [commander], ["B", "G"])).map(({ id }) => id);
  expect(await toPlan(B)).toEqual(["1", "6"]);
  expect(await toPlan(D)).toEqual(["1", "3", "6"]);
});

it.each([
  ["is much smaller", () => save([variant("1", [use(A), use(B)])])],
  [
    "is broken",
    () =>
      save([
        ...Array.from({ length: 20 }, (_, n) =>
          variant(`${n}`, [use(A), use(B)]),
        ),
        { id: "x" },
      ]),
  ],
])("keeps the current combos if the file %s", async (_, makeFile) => {
  const input = await save(
    Array.from({ length: 20 }, (_, n) => variant(`${n}`, [use(A), use(B)])),
  );
  await run(input);
  await expect(run(await makeFile())).rejects.toThrow();
  expect(await db.$count(combos)).toBe(20);
  expect(await combosDate(db)).toEqual(input.updatedAt);
});
