import { cardTags, createDeck, localUser, users } from "@arcanum/db";
import {
  addTestCatalog,
  cardId,
  createTestDatabase,
} from "@arcanum/db/testing";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { DeckView } from "./deck-view.ts";
import { type DeckEdit, editDeck } from "./edit-deck.ts";
import { findGuide, findPackages, findSwaps, findWeak } from "./find-swaps.ts";

const database = await createTestDatabase();
const { db } = database;
afterAll(() => database.close());

let ownerId: string;
let deck: DeckView;
const BOSS = cardId("Boss");
const RING = cardId("Ring");

beforeAll(async () => {
  await addTestCatalog(db, [
    { name: "Boss", typeLine: "Legendary Creature — Goblin", colors: ["R"] },
    { name: "Queen", typeLine: "Legendary Creature — Elf", colors: ["G"] },
    { name: "Ring" },
    { name: "Relic" },
    { name: "Mountain", typeLine: "Basic Land — Mountain", colors: ["R"] },
  ]);
  ownerId = await localUser(db);
});
beforeEach(async () => {
  const { id } = await createDeck(db, ownerId, "Deck");
  deck = await ok(
    { type: "commanders", oracleIds: [BOSS], replace: false },
    { id, revision: 1 },
  );
});

const send = (edit: unknown, { id, revision } = deck, owner = ownerId) =>
  editDeck(db, owner, { deckId: id, revision, edit });
async function ok(edit: DeckEdit, to: { id: string; revision: number } = deck) {
  const result = await send(edit, to as DeckView);
  if (!result.ok) throw new Error(result.messages.join());
  deck = result.deck;
  return deck;
}

it("applies each kind of edit", async () => {
  await ok({ type: "change", oracleId: RING, by: 3 });
  await ok({ type: "change", oracleId: RING, by: -1 });
  expect(deck.content.cards).toEqual([{ oracleId: RING, quantity: 2 }]);
  expect(deck.cards[RING]?.name).toBe("Ring");
  await ok({ type: "lock", oracleId: RING, quantity: 2 });
  expect(await send({ type: "remove", oracleId: RING })).toEqual({
    ok: false,
    messages: [
      "Ring is locked: the deck needs 2 and would have 0. You can lock fewer copies or unlock it.",
    ],
  });
  await ok({ type: "unlock", oracleId: RING });
  await ok({ type: "remove", oracleId: RING });
  await ok({ type: "exclude", oracleId: RING });
  expect(await send({ type: "undo" })).toMatchObject({ ok: false });
  await ok({ type: "unlock", oracleId: RING });
  await ok({ type: "undo" });
  expect(deck.content.cards).toHaveLength(1);
  await ok({ type: "restore", version: 1 });
  expect(deck).toMatchObject({ canUndo: false, content: { commanders: [] } });
  await ok({ type: "rename", name: "  New name " });
  expect(deck.name).toBe("New name");
  expect(deck.history.map((version) => version.summary)).toEqual([
    "Removed Ring",
    "Removed Ring",
    "Added 3 Ring",
    "Commander: Boss",
    "Created",
  ]);
});

it("replaces a commander only when confirmed", async () => {
  const edit = { type: "commanders" as const, oracleIds: [cardId("Queen")] };
  expect(await send({ ...edit, replace: false })).toMatchObject({ ok: false });
  expect((await ok({ ...edit, replace: true })).content.commanders).toEqual([
    cardId("Queen"),
  ]);
});

it("swaps a card in one step, and suggests what for", async () => {
  const RELIC = cardId("Relic");
  await db
    .insert(cardTags)
    .values({ oracleId: RELIC, tags: ["ramp"] })
    .onConflictDoNothing();
  await ok({ type: "change", oracleId: RING, by: 1 });
  expect(await findSwaps(db, ownerId, deck.id, RING)).toMatchObject({
    swaps: [{ card: { name: "Relic" }, usd: null, owned: false }],
  });
  await ok({ type: "swap", oracleId: RING, for: RELIC });
  expect(deck.content.cards).toEqual([{ oracleId: RELIC, quantity: 1 }]);
  expect(deck.history[0]?.summary).toBe("Swapped Ring for Relic");
  expect(await send({ type: "swap", oracleId: RING, for: RELIC })).toEqual({
    ok: false,
    messages: ["The card to replace is not in the deck."],
  });
  await ok({ type: "undo" });
  await ok({ type: "lock", oracleId: RING, quantity: 1 });
  expect(await findSwaps(db, ownerId, deck.id, RING)).toEqual({
    message: "This card is locked. Unlock it to replace it.",
  });
  expect(
    await send({ type: "swap", oracleId: RING, for: RELIC }),
  ).toMatchObject({ ok: false });
  await db.delete(cardTags);
});

it("guides a build, and stops offering a card once it is excluded", async () => {
  const RELIC = cardId("Relic");
  const place = { skip: [] };
  await db.insert(cardTags).values({ oracleId: RELIC, tags: ["ramp"] });
  expect(await findGuide(db, ownerId, deck.id, place)).toMatchObject({
    current: "ramp",
    options: [{ card: { name: "Relic" }, usd: null, owned: false }],
  });
  // Taking it keeps the reasons.
  const reasons = [{ kind: "need" as const, goal: "ramp", had: 0, aim: 10 }];
  await ok({ type: "change", oracleId: RELIC, by: 1, reasons });
  expect(deck.reasons[RELIC]).toEqual(reasons);
  await ok({ type: "undo" });
  expect(
    await send({
      type: "change",
      oracleId: RELIC,
      by: 1,
      reasons: [{ kind: "made_up" }],
    }),
  ).toMatchObject({ ok: false });

  await ok({ type: "exclude", oracleId: RELIC });
  const after = await findGuide(db, ownerId, deck.id, place);
  expect(JSON.stringify(after)).toContain("open_slots");
  expect(JSON.stringify(after)).not.toContain("Relic");
  await db.delete(cardTags);
  expect(await findGuide(db, ownerId, deck.id, place)).toEqual({
    message: expect.stringContaining("card tags"),
  });
});

it("finds the cards to replace first, but never a locked one", async () => {
  const RELIC = cardId("Relic");
  await db.insert(cardTags).values({ oracleId: RELIC, tags: ["ramp"] });
  await ok({ type: "change", oracleId: RING, by: 1 });
  expect(await findWeak(db, ownerId, deck.id)).toMatchObject({
    weak: [
      {
        oracleId: RING,
        reasons: [{ kind: "no_job" }],
        better: { card: { name: "Relic" }, usd: null, owned: false },
      },
    ],
  });
  await ok({ type: "lock", oracleId: RING, quantity: 1 });
  expect(await findWeak(db, ownerId, deck.id)).toEqual({ weak: [] });
  await db.delete(cardTags);
  expect(await findWeak(db, ownerId, deck.id)).toEqual({
    message: expect.stringContaining("card tags"),
  });
});

it("says why it cannot build with too many copies of a card", async () => {
  const build = { type: "build" };
  await db.insert(cardTags).values({ oracleId: RING, tags: ["ramp"] });
  await ok({ type: "change", oracleId: BOSS, by: 1 });
  expect(await send(build)).toEqual({
    ok: false,
    messages: [
      "The deck has 2 copies of Boss; the limit is 1. You can remove it from the deck.",
    ],
  });
  await ok({ type: "remove", oracleId: BOSS });
  await ok({ type: "lock", oracleId: RING, quantity: 2 });
  expect(await send(build)).toEqual({
    ok: false,
    messages: [
      "The deck has 2 copies of Ring; the limit is 1. You can lock fewer copies.",
    ],
  });
  await db.delete(cardTags);
});

it("says why it cannot build when every basic land is excluded", async () => {
  await ok({ type: "exclude", oracleId: cardId("Mountain") });
  await db.insert(cardTags).values({ oracleId: RING, tags: ["ramp"] });
  expect(await send({ type: "build" })).toEqual({
    ok: false,
    messages: [
      "You excluded every basic land that this deck could use, and it needs some. You can allow it again.",
    ],
  });
  await db.delete(cardTags);
});

it("fills a deck, or says why it cannot", async () => {
  const start = deck.version;
  expect(await send({ type: "build" })).toMatchObject({
    ok: false,
    messages: [expect.stringContaining("card tags")],
  });
  await db.insert(cardTags).values({ oracleId: RING, tags: ["ramp"] });
  await ok({ type: "exclude", oracleId: cardId("Relic") });
  await ok({ type: "build" });
  const copies = deck.content.cards.reduce((n, card) => n + card.quantity, 0);
  expect(copies + deck.content.commanders.length).toBe(100);
  expect(deck.validation.status).toBe("legal");
  expect(deck.content.cards.map((card) => card.oracleId)).not.toContain(
    cardId("Relic"),
  );
  const MOUNTAIN = cardId("Mountain");
  const why = [{ kind: "basic_land" }];
  expect(deck.reasons[MOUNTAIN]).toEqual(why);
  // Reasons stay through other edits, but not when a card leaves and the player adds it again.
  await ok({ type: "change", oracleId: MOUNTAIN, by: -1 });
  await ok({ type: "change", oracleId: MOUNTAIN, by: 1 });
  expect(deck.reasons[MOUNTAIN]).toEqual(why);
  await ok({ type: "remove", oracleId: MOUNTAIN });
  await ok({ type: "change", oracleId: MOUNTAIN, by: 1 });
  expect(deck.reasons).not.toHaveProperty(MOUNTAIN);
  for (let n = 0; n < 4; n++) await ok({ type: "undo" });
  expect(deck.reasons[MOUNTAIN]).toEqual(why);
  expect(await send({ type: "build" })).toMatchObject({
    ok: false,
    messages: [expect.stringContaining("already full")],
  });
  await ok({ type: "undo" });
  expect(deck.version).toBe(start);
  await ok({ type: "unlock", oracleId: cardId("Relic") });
});

it("returns the latest deck when the browser's copy is old", async () => {
  const old = deck;
  await ok({ type: "change", oracleId: RING, by: 1 });
  expect(
    await send({ type: "change", oracleId: RING, by: 1 }, old),
  ).toMatchObject({
    ok: false,
    deck: { revision: deck.revision, content: deck.content },
  });
});

it("refuses bad input and other people's decks", async () => {
  for (const edit of [
    null,
    { type: "drop" },
    { type: "change", oracleId: "x", by: 1 },
    { type: "change", oracleId: RING, by: 1.5 },
    { type: "rename", name: " " },
  ])
    expect(await send(edit)).toMatchObject({ ok: false });
  const [stranger] = await db.insert(users).values({}).returning();
  expect(await send({ type: "undo" }, deck, stranger?.id)).toEqual({
    ok: false,
    messages: ["This deck no longer exists."],
  });
});

it("makes several swaps in one step, or none of them", async () => {
  const RELIC = cardId("Relic");
  const MOUNTAIN = cardId("Mountain");
  await ok({ type: "change", oracleId: RING, by: 1 });
  await ok({ type: "change", oracleId: MOUNTAIN, by: 3 });
  const swaps = {
    type: "package" as const,
    cuts: [
      { oracleId: RING, quantity: 1 },
      { oracleId: MOUNTAIN, quantity: 1 },
    ],
    adds: [
      {
        oracleId: RELIC,
        quantity: 1,
        reasons: [{ kind: "best_left" as const }],
      },
      { oracleId: cardId("Queen"), quantity: 1, reasons: [] },
    ],
  };
  await ok(swaps);
  expect(
    new Map(deck.content.cards.map((c) => [c.oracleId, c.quantity])),
  ).toEqual(
    new Map([
      [MOUNTAIN, 2],
      [RELIC, 1],
      [cardId("Queen"), 1],
    ]),
  );
  expect(deck.reasons[RELIC]).toEqual([{ kind: "best_left" }]);
  expect(deck.history[0]?.summary).toBe(
    "Swapped 2 cards: Ring, Mountain for Relic, Queen",
  );
  const { version } = deck;
  // Ring is gone, so nothing may change.
  expect(await send(swaps)).toMatchObject({ ok: false });
  await ok({ type: "undo" });
  expect(deck.content.cards).toHaveLength(2);
  expect(deck.version).not.toBe(version);
});

it("finds nothing big to change in a deck that is not full", async () => {
  await db
    .insert(cardTags)
    .values({ oracleId: RING, tags: ["ramp"] })
    .onConflictDoNothing();
  expect(await findPackages(db, ownerId, deck.id)).toEqual({ packages: [] });
  await db.delete(cardTags);
});
