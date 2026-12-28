import { afterAll, beforeAll, expect, it } from "vitest";
import { readDeck } from "./read-deck.ts";
import { addTestCatalog, cardId, printingId } from "./test-cards.ts";
import { createTestDatabase } from "./testing.ts";

const database = await createTestDatabase();
const { db } = database;
afterAll(() => database.close());

beforeAll(async () => {
  await addTestCatalog(db, [
    {
      name: "Sol Ring",
      alsoIn: [
        { set: "aaa", number: "7" },
        { set: "bbb", number: "8a" },
      ],
    },
    { name: "Forest" },
    { name: "Command Tower" },
    { name: "Command Tower Guard" },
    { name: "Garrison", layout: "meld" },
    { name: "Township", layout: "meld" },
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

it("reads doubled names and names with what the card melds into", async () => {
  const { content, problems, notes } = await readDeck(
    db,
    "1 Sol Ring // Sol Ring\n1 Garrison // Township",
  );
  expect({ problems, notes }).toEqual({ problems: [], notes: [] });
  expect(content.cards.map((card) => card.oracleId)).toEqual([
    cardId("Sol Ring"),
    cardId("Garrison", "legal", "meld"),
  ]);
  // Two different cards are not one, so the player hears about the guess.
  expect((await readDeck(db, "1 Sol Ring // Forest")).notes).toEqual([
    'Line 1: read "Sol Ring // Forest" as Sol Ring',
  ]);
});

it("keeps the version a list names", async () => {
  const versionIn = async (line: string) =>
    (await readDeck(db, line)).content.printings;
  const id = cardId("Sol Ring");
  expect(await versionIn("1 Sol Ring (AAA) 7")).toEqual({
    [id]: printingId("Sol Ring", "aaa"),
  });
  expect(await versionIn("1 Sol Ring (BBB)")).toEqual({
    [id]: printingId("Sol Ring", "bbb"),
  });
  // A version we do not know is left to the player.
  expect(await versionIn("1 Sol Ring (AAA) 9")).toEqual({});
  expect(await versionIn("1 Sol Ring")).toEqual({});
});
