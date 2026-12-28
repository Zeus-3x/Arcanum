import { addTestCatalog, createTestDatabase } from "@arcanum/db/testing";
import { expect, it } from "vitest";
import { loadWelcomeCards } from "./welcome-cards.ts";

const ALL = [
  "Muldrotha, the Gravetide",
  "Krenko, Mob Boss",
  "Chatterfang, Squirrel General",
  "Second Harvest",
  "Chitterspitter",
  "Idol of Oblivion",
];

async function cardsFrom(names: string[]) {
  const { db, close } = await createTestDatabase();
  try {
    await addTestCatalog(
      db,
      names.map((name) => ({ name })),
    );
    return await loadWelcomeCards(db);
  } finally {
    await close();
  }
}

it("shows the example only if the catalog has all of its cards", async () => {
  expect(await cardsFrom(ALL.slice(1))).toBeUndefined();
  expect(await cardsFrom(ALL.slice(0, -1))).toBeUndefined();
  const cards = await cardsFrom(ALL);
  expect(cards?.hero.at(-1)?.name).toBe("Chatterfang, Squirrel General");
  expect(cards?.picks).toHaveLength(3);
});
