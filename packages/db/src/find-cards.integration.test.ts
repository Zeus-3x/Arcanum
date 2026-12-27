import { afterAll, beforeAll, expect, it } from "vitest";
import { findCardsByName } from "./find-cards.ts";
import { addTestCatalog, cardId } from "./test-cards.ts";
import { createTestDatabase } from "./testing.ts";

const database = await createTestDatabase();
afterAll(() => database.close());

let found: Awaited<ReturnType<typeof findCardsByName>>;
beforeAll(async () => {
  await addTestCatalog(database.db, [{ name: "Old Card" }], "retired");
  await addTestCatalog(database.db, [
    { name: "Fire // Ice", layout: "split" },
    { name: "Fire", legality: "not_legal" },
    { name: "Goblin", layout: "token", legality: "not_legal" },
    { name: "Twin", legality: "not_legal" },
    { name: "Twin" },
    { name: "Day // Night", layout: "transform" },
    { name: "Summon: Choco/Mog", layout: "saga" },
  ]);
  found = await findCardsByName(database.db, [
    "old card",
    "FIRE/ICE",
    "Fire",
    "Goblin",
    "Twin",
    "day",
    "Missing",
    "Summon: Choco/Mog",
  ]);
});

it("finds published cards by full or front name", () => {
  expect(found.get("fire // ice")?.name).toBe("Fire // Ice");
  expect(found.get("day")?.name).toBe("Day // Night");
  expect(found.get("summon: choco // mog")?.name).toBe("Summon: Choco/Mog");
});
it("prefers an exact name over another card's front face", () => {
  expect(found.get("fire")?.name).toBe("Fire");
});
it("prefers the Commander-legal card when names clash", () => {
  expect(found.get("twin")?.oracleId).toBe(cardId("Twin"));
});
it("leaves out tokens, old catalogs and unknown names", () => {
  for (const name of ["goblin", "old card", "missing"])
    expect(found.has(name)).toBe(false);
});
