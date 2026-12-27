import { afterAll, beforeAll, expect, it } from "vitest";
import { readDeck } from "./read-deck.ts";
import { addTestCatalog, cardId } from "./test-cards.ts";
import { createTestDatabase } from "./testing.ts";

const database = await createTestDatabase();
const { db } = database;
afterAll(() => database.close());

beforeAll(async () => {
  await addTestCatalog(db, [
    { name: "Sol Ring" },
    { name: "Forest" },
    { name: "Command Tower" },
    { name: "Command Tower Guard" },
  ]);
});

it("reads names that also say which version it is, and says so", async () => {
  const { content, problems, notes } = await readDeck(
    db,
    "1 Sol Ring Wakanda\n1 Command Tower Guard Wakanda Forever\n1 Command Tower",
  );
  expect(problems).toEqual([]);
  expect(content.cards.map((card) => card.oracleId)).toEqual(
    ["Sol Ring", "Command Tower Guard", "Command Tower"].map((name) =>
      cardId(name),
    ),
  );
  expect(notes).toEqual([
    'Line 1: read "Sol Ring Wakanda" as Sol Ring',
    'Line 2: read "Command Tower Guard Wakanda Forever" as Command Tower Guard',
  ]);
});

it("does not guess from one word", async () => {
  const { problems } = await readDeck(db, "1 Forest Bear");
  expect(problems).toEqual(['Line 1: no card named "Forest Bear"']);
});
