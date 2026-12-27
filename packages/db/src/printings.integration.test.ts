import { afterAll, beforeAll, expect, it } from "vitest";
import { createDeck, deckSummaries, saveDeck, undo } from "./decks.ts";
import { localUser } from "./local-user.ts";
import { cheapestUsd, tcgplayerProducts } from "./prices.ts";
import { cardPrintings } from "./printings.ts";
import { addTestCatalog, cardId, printingId } from "./test-cards.ts";
import { createTestDatabase } from "./testing.ts";

const database = await createTestDatabase();
const { db } = database;
afterAll(() => database.close());

const RING = cardId("Ring");
const OLD = printingId("Ring", "old");
let ownerId: string;
beforeAll(async () => {
  await addTestCatalog(db, [
    { name: "Boss", typeLine: "Legendary Creature — Goblin" },
    {
      name: "Ring",
      usd: "1.00",
      tcgplayerId: 11,
      alsoIn: [
        { set: "old", number: "7", usd: "30.00", tcgplayerId: 22 },
        { set: "odd", number: "8" },
      ],
    },
  ]);
  ownerId = await localUser(db);
});

it("lists every version of a card, newest first", async () => {
  const sets = (await cardPrintings(db, RING)).map(({ setCode }) => setCode);
  expect(sets).toEqual(["tst", "odd", "old"]);
});

it("saves versions with the deck, so undo covers them", async () => {
  const deck = await createDeck(db, ownerId, "Versions", {
    commanders: [cardId("Boss")],
    cards: [{ oracleId: RING, quantity: 1 }],
  });
  const ref = { ownerId, deckId: deck.id };
  const picked = await saveDeck(
    db,
    { ...ref, expectedRevision: deck.revision },
    { ...deck.content, printings: { [RING]: OLD } },
    { summary: "Picked" },
  );
  expect(picked.printings.get(RING)?.setCode).toBe("old");
  expect(await cheapestUsd(db, [RING], picked.printings.values())).toEqual(
    new Map([[RING, 30]]),
  );
  const undone = await undo(db, { ...ref, expectedRevision: picked.revision });
  expect(undone.printings.size).toBe(0);
  // Without the card there is nothing to remember.
  const removed = await saveDeck(
    db,
    { ...ref, expectedRevision: undone.revision },
    { ...picked.content, cards: [] },
    { summary: "Removed" },
  );
  expect(removed.content.printings).toEqual({});
});

it("does not know the price of a version without one", async () => {
  const odd = (await cardPrintings(db, RING)).filter(
    ({ setCode }) => setCode === "odd",
  );
  expect(await cheapestUsd(db, [RING], odd)).toEqual(new Map());
});

it("refuses a version of another card, and shows a commander's version in the list of decks", async () => {
  const content = { commanders: [cardId("Boss")], cards: [] };
  await expect(
    createDeck(db, ownerId, "Wrong", {
      ...content,
      printings: { [cardId("Boss")]: OLD },
    }),
  ).rejects.toThrow("different card");
  const boss = printingId("Boss");
  const { id } = await createDeck(db, ownerId, "Right", {
    ...content,
    printings: { [cardId("Boss")]: boss },
  });
  const summary = (await deckSummaries(db, ownerId)).find(
    (deck) => deck.id === id,
  );
  expect(summary?.printings.get(cardId("Boss"))?.scryfallId).toBe(boss);
});

it("finds the product to buy: the picked version, or the cheapest", async () => {
  const versions = await cardPrintings(db, RING);
  const picked = (set: string) =>
    versions.filter(({ setCode }) => setCode === set);
  const ids = [RING, cardId("Boss")];
  expect(await tcgplayerProducts(db, ids)).toEqual(new Map([[RING, 11]]));
  expect(await tcgplayerProducts(db, ids, picked("old"))).toEqual(
    new Map([[RING, 22]]),
  );
  // Not sold there, so the cheapest one has to do.
  expect(await tcgplayerProducts(db, ids, picked("odd"))).toEqual(
    new Map([[RING, 11]]),
  );
});
