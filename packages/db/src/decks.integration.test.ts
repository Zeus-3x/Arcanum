import type { CommanderDeck } from "@arcanum/core";
import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createDeck,
  type Deck,
  DeckConflictError,
  type DeckRef,
  deckSummaries,
  deleteDeck,
  listDecks,
  listVersions,
  loadDeck,
  removeConstraint,
  restoreVersion,
  StaleDeckError,
  saveDeck,
  setConstraints,
  undo,
} from "./decks.ts";
import {
  cards,
  catalogSnapshots,
  deckConstraints,
  deckEntries,
  decks,
  deckVersions,
  users,
} from "./schema.ts";
import { addTestCatalog, cardId, printingId } from "./test-cards.ts";
import { createTestDatabase } from "./testing.ts";

const database = await createTestDatabase();
const { db } = database;
afterAll(() => database.close());

const GOBLIN = "Goblin Boss";
const PIXIE = "Pixie Queen";
beforeAll(() =>
  addTestCatalog(db, [
    { name: GOBLIN, typeLine: "Legendary Creature — Goblin", colors: ["R"] },
    { name: PIXIE, typeLine: "Legendary Creature — Faerie", colors: ["U"] },
    { name: "Mountain", typeLine: "Basic Land — Mountain", colors: ["R"] },
    { name: "Wastes", typeLine: "Basic Land" },
    { name: "Ring" },
    { name: "Boots" },
    { name: "Bolt", typeLine: "Instant", colors: ["R"] },
    { name: "Lotus", legality: "banned" },
  ]),
);

let ownerId: string;
const newUser = async () => {
  const [user] = await db.insert(users).values({}).returning();
  if (!user) throw new Error("No user");
  return user.id;
};
beforeEach(async () => {
  ownerId = await newUser();
});

const content = (
  commander: string | undefined,
  list: Record<string, number>,
): CommanderDeck => ({
  commanders: commander ? [cardId(commander)] : [],
  cards: Object.entries(list).map(([name, quantity]) => ({
    oracleId: cardId(name),
    quantity,
  })),
});
const ref = (deck: Deck): DeckRef => ({
  ownerId,
  deckId: deck.id,
  expectedRevision: deck.revision,
});
const copies = (deck: Deck, name: string) =>
  deck.content.cards.find((card) => card.oracleId === cardId(name))?.quantity ??
  0;
const require = (name: string, quantity = 1) => ({
  oracleId: cardId(name),
  kind: "require" as const,
  quantity,
});
const exclude = (name: string) => ({
  oracleId: cardId(name),
  kind: "exclude" as const,
});
const edit = (deck: Deck, next: CommanderDeck, changeCommander = false) =>
  saveDeck(db, ref(deck), next, { summary: "Edit", changeCommander });

async function conflictsOf(action: Promise<unknown>): Promise<string[]> {
  const error = await action.then(
    () => undefined,
    (reason) => reason,
  );
  if (!(error instanceof DeckConflictError))
    throw new Error("Expected a conflict", { cause: error });
  for (const conflict of error.conflicts)
    expect(conflict.resolutions.length).toBeGreaterThan(0);
  return error.conflicts.map((conflict) => conflict.code);
}

describe("saved decks", () => {
  it("starts empty or from a list, and combines repeated cards", async () => {
    expect((await createDeck(db, ownerId, "Empty")).validation.status).toBe(
      "illegal",
    );
    const list = content(GOBLIN, { Mountain: 98 });
    const deck = await createDeck(db, ownerId, "Goblins", {
      ...list,
      cards: [...list.cards, { oracleId: cardId("Mountain"), quantity: 1 }],
    });
    expect(copies(deck, "Mountain")).toBe(99);
    expect(deck.validation.status).toBe("legal");
    expect((await listDecks(db, ownerId)).map((d) => d.name)).toEqual([
      "Goblins",
      "Empty",
    ]);
  });

  it("keeps every version unchanged, and moves between them", async () => {
    const v1 = await createDeck(
      db,
      ownerId,
      "Deck",
      content(GOBLIN, { Ring: 1 }),
    );
    const v2 = await edit(v1, content(GOBLIN, { Boots: 1 }));
    const back = await undo(db, ref(v2));
    expect(back).toMatchObject({ version: 1, content: v1.content });
    expect((await restoreVersion(db, ref(back), 2)).content).toEqual(
      v2.content,
    );
    const again = await undo(db, ref(await loadDeck(db, ownerId, v1.id)));
    const v3 = await edit(again, content(GOBLIN, { Bolt: 1 }));
    expect(v3).toMatchObject({ version: 3, parentVersion: 1 });
    expect(
      (await listVersions(db, ownerId, v1.id)).map((v) => v.number),
    ).toEqual([3, 2, 1]);
    await expect(undo(db, ref(again))).rejects.toThrow("changed since");
  });

  it("summarizes the version each deck shows now", async () => {
    const goblins = await createDeck(
      db,
      ownerId,
      "Goblins",
      content(GOBLIN, { Mountain: 99 }),
    );
    const undone = await edit(goblins, content(GOBLIN, { Ring: 1 }));
    await undo(db, ref(undone));
    await createDeck(db, ownerId, "Empty");
    expect(await deckSummaries(db, ownerId)).toMatchObject([
      { name: "Empty", size: 0, status: "illegal", commanders: [] },
      {
        name: "Goblins",
        size: 100,
        status: "legal",
        colorIdentity: ["R"],
        commanders: [{ oracleId: goblins.content.commanders[0] }],
      },
    ]);
  });

  it("has nothing to undo at the first version", async () => {
    await expect(
      undo(db, ref(await createDeck(db, ownerId, "Deck"))),
    ).rejects.toThrow("nothing to undo");
  });

  it("refuses cards that do not exist and impossible quantities", async () => {
    const unknown = {
      commanders: [],
      cards: [
        { oracleId: "00000000-0000-4000-8000-000000000000", quantity: 1 },
      ],
    };
    expect(await conflictsOf(createDeck(db, ownerId, "Deck", unknown))).toEqual(
      ["unknown_card"],
    );
    await expect(
      createDeck(db, ownerId, "Deck", content(GOBLIN, { Ring: 0 })),
    ).rejects.toThrow(RangeError);
    expect(await listDecks(db, ownerId)).toEqual([]);
  });

  it("keeps decks private to their owner", async () => {
    const deck = await createDeck(
      db,
      ownerId,
      "Mine",
      content(GOBLIN, { Ring: 1 }),
    );
    const stranger = { ...ref(deck), ownerId: await newUser() };
    const attempts = [
      loadDeck(db, stranger.ownerId, deck.id),
      listVersions(db, stranger.ownerId, deck.id),
      saveDeck(db, stranger, deck.content, { summary: "Hijack" }),
      setConstraints(db, stranger, [require("Boots")]),
      removeConstraint(db, stranger, cardId("Ring")),
      undo(db, stranger),
      deleteDeck(db, stranger),
    ];
    for (const attempt of await Promise.allSettled(attempts)) {
      expect(attempt).toMatchObject({
        status: "rejected",
        reason: { message: "Deck not found" },
      });
    }
    expect(await loadDeck(db, ownerId, deck.id)).toEqual(deck);
  });

  it("deletes everything that belongs to a deck", async () => {
    const deck = await setConstraints(
      db,
      ref(await createDeck(db, ownerId, "Deck", content(GOBLIN, { Ring: 1 }))),
      [require("Boots")],
    );
    await deleteDeck(db, ref(deck));
    for (const table of [deckVersions, deckEntries, deckConstraints]) {
      expect(
        await db
          .select({ n: count() })
          .from(table)
          .where(eq(table.deckId, deck.id)),
      ).toEqual([{ n: 0 }]);
    }
  });
});

describe("locks", () => {
  it("can be set before there is a commander, and adds the card", async () => {
    const deck = await setConstraints(
      db,
      ref(await createDeck(db, ownerId, "Idea")),
      [require("Bolt")],
    );
    expect(copies(deck, "Bolt")).toBe(1);
    expect(deck.lockConflicts).toEqual([]);
    expect((await listVersions(db, ownerId, deck.id))[0]?.summary).toBe(
      "Locked Bolt",
    );
  });

  it("refuses an edit that drops a locked card, and changes nothing", async () => {
    const deck = await setConstraints(
      db,
      ref(await createDeck(db, ownerId, "Deck", content(GOBLIN, { Ring: 1 }))),
      [require("Ring")],
    );
    expect(
      await conflictsOf(edit(deck, content(GOBLIN, { Boots: 1 }))),
    ).toEqual(["required_card_missing"]);
    expect(await loadDeck(db, ownerId, deck.id)).toEqual(deck);
  });

  it("counts copies, and counts a commander as one", async () => {
    let deck = await createDeck(
      db,
      ownerId,
      "Deck",
      content(GOBLIN, { Mountain: 5 }),
    );
    deck = await setConstraints(db, ref(deck), [
      require("Mountain", 30),
      require(GOBLIN),
    ]);
    expect(copies(deck, "Mountain")).toBe(30);
    expect(copies(deck, GOBLIN)).toBe(0);
    expect(
      await conflictsOf(edit(deck, content(GOBLIN, { Mountain: 29 }))),
    ).toEqual(["required_card_missing"]);
    expect(
      copies(await edit(deck, content(GOBLIN, { Mountain: 31 })), "Mountain"),
    ).toBe(31);
  });

  it("stops undo and restore from dropping a locked card", async () => {
    const before = await createDeck(db, ownerId, "Deck", content(GOBLIN, {}));
    const locked = await setConstraints(db, ref(before), [require("Ring")]);
    expect(await conflictsOf(undo(db, ref(locked)))).toEqual([
      "required_card_missing",
    ]);
    const unlocked = await removeConstraint(db, ref(locked), cardId("Ring"));
    expect(copies(unlocked, "Ring")).toBe(1);
    expect(copies(await undo(db, ref(unlocked)), "Ring")).toBe(0);
  });

  it("keeps excluded cards out", async () => {
    let deck = await createDeck(
      db,
      ownerId,
      "Deck",
      content(GOBLIN, { Ring: 1 }),
    );
    expect(
      await conflictsOf(setConstraints(db, ref(deck), [exclude("Ring")])),
    ).toEqual(["excluded_card_present"]);
    deck = await setConstraints(db, ref(deck), [exclude("Boots")]);
    expect(
      await conflictsOf(edit(deck, content(GOBLIN, { Boots: 1 }))),
    ).toEqual(["excluded_card_present"]);
    expect(
      await conflictsOf(
        edit(deck, { ...deck.content, companion: cardId("Boots") }),
      ),
    ).toEqual(["excluded_card_present"]);
  });

  it("does not let a card be required and excluded, whichever comes first", async () => {
    let deck = await createDeck(db, ownerId, "Deck", content(GOBLIN, {}));
    deck = await setConstraints(db, ref(deck), [
      require("Ring"),
      exclude("Boots"),
    ]);
    expect(
      await conflictsOf(setConstraints(db, ref(deck), [exclude("Ring")])),
    ).toEqual(["required_and_excluded"]);
    expect(
      await conflictsOf(setConstraints(db, ref(deck), [require("Boots")])),
    ).toEqual(["required_and_excluded"]);
    expect(
      await conflictsOf(
        setConstraints(db, ref(deck), [require("Bolt"), exclude("Bolt")]),
      ),
    ).toEqual(["required_and_excluded"]);
    expect(await loadDeck(db, ownerId, deck.id)).toEqual(deck);
  });

  it("does not let a preference replace a hard rule, but allows the reverse", async () => {
    const prefer = { oracleId: cardId("Ring"), kind: "prefer" as const };
    let deck = await setConstraints(
      db,
      ref(await createDeck(db, ownerId, "Deck")),
      [prefer],
    );
    expect(copies(deck, "Ring")).toBe(0);
    deck = await setConstraints(db, ref(deck), [require("Ring")]);
    expect(await conflictsOf(setConstraints(db, ref(deck), [prefer]))).toEqual([
      "would_weaken_constraint",
    ]);
  });

  it("applies several changes together or not at all", async () => {
    const deck = await createDeck(
      db,
      ownerId,
      "Deck",
      content(GOBLIN, { Ring: 1 }),
    );
    expect(
      await conflictsOf(
        setConstraints(db, ref(deck), [require("Boots"), exclude("Ring")]),
      ),
    ).toEqual(["excluded_card_present"]);
    expect(await loadDeck(db, ownerId, deck.id)).toEqual(deck);
  });

  it("remembers an exact printing, if it is of that card", async () => {
    const deck = await createDeck(db, ownerId, "Deck");
    const locked = await setConstraints(db, ref(deck), [
      { ...require("Ring"), printingId: printingId("Ring") },
    ]);
    expect(locked.constraints[0]?.printingId).toBe(printingId("Ring"));
    await expect(
      setConstraints(db, ref(locked), [
        { ...require("Boots"), printingId: printingId("Ring") },
      ]),
    ).rejects.toThrow("different card");
  });
});

describe("commanders and lock conflicts", () => {
  it("replaces a commander only when asked", async () => {
    const deck = await createDeck(
      db,
      ownerId,
      "Deck",
      content(GOBLIN, { Ring: 1 }),
    );
    const next = content(PIXIE, { Ring: 1 });
    expect(await conflictsOf(edit(deck, next))).toEqual(["commander_locked"]);
    expect((await edit(deck, next, true)).content.commanders).toEqual([
      cardId(PIXIE),
    ]);
  });

  it("rechecks locked cards when the commander changes", async () => {
    let deck = await setConstraints(
      db,
      ref(await createDeck(db, ownerId, "Deck", content(GOBLIN, {}))),
      [require("Bolt")],
    );
    expect(deck.lockConflicts).toEqual([]);
    deck = await edit(deck, content(PIXIE, { Bolt: 1 }), true);
    expect(deck.lockConflicts).toMatchObject([
      {
        code: "outside_color_identity",
        cards: [cardId("Bolt")],
        resolutions: ["change_commander", "remove_constraint"],
      },
    ]);
    expect(copies(deck, "Bolt")).toBe(1);
  });

  it("never calls a deck with an illegal lock legal", async () => {
    const lotus = cardId("Lotus", "banned");
    let deck = await createDeck(
      db,
      ownerId,
      "Deck",
      content(GOBLIN, { Mountain: 98 }),
    );
    expect(deck.validation.status).toBe("illegal");
    deck = await setConstraints(db, ref(deck), [
      { oracleId: lotus, kind: "require" },
    ]);
    expect(deck.validation).toMatchObject({
      status: "illegal",
      issues: [{ code: "banned_card" }],
    });
    expect(deck.lockConflicts.map((c) => c.code)).toEqual(["banned_card"]);
  });

  it("reports too many locks, and too many copies", async () => {
    const deck = await createDeck(db, ownerId, "Deck", content(GOBLIN, {}));
    const many = await setConstraints(db, ref(deck), [
      require("Mountain", 99),
      require("Ring", 2),
    ]);
    expect(many.lockConflicts.map((c) => c.code).sort()).toEqual([
      "too_many_copies",
      "too_many_required_cards",
    ]);
  });
});

describe("changes at the same time", () => {
  it("lets only one of two edits through", async () => {
    const deck = await createDeck(db, ownerId, "Deck", content(GOBLIN, {}));
    const results = await Promise.allSettled([
      edit(deck, content(GOBLIN, { Ring: 1 })),
      edit(deck, content(GOBLIN, { Boots: 1 })),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect((await loadDeck(db, ownerId, deck.id)).version).toBe(2);
  });

  it("makes an edit wait for a lock being saved, then refuses it", async () => {
    const deck = await createDeck(
      db,
      ownerId,
      "Deck",
      content(GOBLIN, { Ring: 1 }),
    );
    let late: Promise<unknown> | undefined;
    // Holds a half-finished lock open while the edit starts.
    await db.transaction(async (tx) => {
      await tx
        .insert(deckConstraints)
        .values({ deckId: deck.id, ...require("Ring") });
      await tx
        .update(decks)
        .set({ revision: deck.revision + 1 })
        .where(eq(decks.id, deck.id));
      late = edit(deck, content(GOBLIN, {})).catch((error) => error);
      await waitUntilBlocked();
    });
    expect(await late).toBeInstanceOf(StaleDeckError);
    expect(copies(await loadDeck(db, ownerId, deck.id), "Ring")).toBe(1);
  });
});

/** Resolves once some query in this database is waiting for another transaction. */
async function waitUntilBlocked() {
  await expect
    .poll(
      async () => {
        const waiting = await db.$client.query(
          "select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
        );
        return waiting.rowCount;
      },
      { timeout: 5000, interval: 10 },
    )
    .toBeGreaterThan(0);
}

// Last, because it changes the shared catalog.
it("keeps decks when a card leaves the catalog, and says so", async () => {
  const deck = await createDeck(
    db,
    ownerId,
    "Deck",
    content(GOBLIN, { Boots: 1 }),
  );
  await db.delete(cards).where(eq(cards.oracleId, cardId("Boots")));
  const after = await loadDeck(db, ownerId, deck.id);
  expect(after.content).toEqual(deck.content);
  expect(after.validation.issues.map((issue) => issue.code)).toContain(
    "unknown_card",
  );
  expect(
    (await edit(after, content(GOBLIN, { Boots: 1, Ring: 1 }))).version,
  ).toBe(2);
  expect(await db.select({ n: count() }).from(catalogSnapshots)).toEqual([
    { n: 1 },
  ]);
});
