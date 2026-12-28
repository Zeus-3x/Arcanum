import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { printings } from "./schema.ts";
import { type CardSearch, searchCards } from "./search-cards.ts";
import { addTestCatalog, cardId } from "./test-cards.ts";
import { createTestDatabase } from "./testing.ts";

const database = await createTestDatabase();
const { db } = database;
afterAll(() => database.close());

beforeAll(async () => {
  await addTestCatalog(db, [{ name: "Retired Ring" }], "retired");
  await addTestCatalog(db, [
    { name: "Ring", manaValue: 3 },
    { name: "Ringer" },
    { name: "A Big Ring", manaValue: 0 },
    { name: "Boring" },
    {
      name: "Lim-Dûl's Vault",
      typeLine: "Instant",
      colors: ["U", "B"],
      oracleText: "Pay 100% of your life.",
    },
    { name: "Sewer Friend", typeLine: "Creature — Rat", colors: ["B"] },
    {
      name: "Sea Friend",
      typeLine: "Legendary Creature — Pirate",
      colors: ["U"],
      oracleText: "Draw a card.",
    },
    {
      name: "Planes Friend",
      typeLine: "Legendary Planeswalker — Friend",
      oracleText: "Planes Friend can be your commander.",
    },
    { name: "Old Relic", typeLine: "Legendary Artifact" },
    {
      name: "Half Angel",
      typeLine: "Legendary Creature — Angel",
      layout: "meld",
      oracleText: "(Melds with Other Half.)",
    },
    {
      name: "Whole Angel",
      typeLine: "Legendary Creature — Angel",
      layout: "meld",
    },
    { name: "Banned Lotus", legality: "banned" },
    { name: "Future Relic", legality: "not_legal", releasedAt: "2999-01-01" },
    { name: "Future Ban", legality: "banned", releasedAt: "2999-01-01" },
    { name: "Ring Token", layout: "token", legality: "not_legal" },
  ]);
});

const search = (filters: Partial<CardSearch>) =>
  searchCards(db, { limit: 50, offset: 0, ...filters });
const names = async (filters: Partial<CardSearch>) =>
  (await search(filters)).cards.map((card) => card.name);

it("puts the closest names first, from the published catalog only", async () => {
  expect(await names({ name: "RING" })).toEqual([
    "Ring",
    "Ringer",
    "A Big Ring",
    "Boring",
  ]);
});
it("ignores accents, punctuation and word order in names", async () => {
  for (const name of ["lim-dul", "Lim Dûls", "vault lim"])
    expect(await names({ name })).toEqual(["Lim-Dûl's Vault"]);
});
it("matches whole words in types", async () => {
  expect(await names({ type: "rat" })).toEqual(["Sewer Friend"]);
  expect(await names({ type: " pirate  LEGENDARY " })).toEqual(["Sea Friend"]);
});
it("matches a phrase in rules text, with no special characters", async () => {
  expect(await names({ text: "draw a CARD" })).toEqual(["Sea Friend"]);
  expect(await names({ text: "100%" })).toEqual(["Lim-Dûl's Vault"]);
  expect(await names({ text: "1%" })).toEqual([]);
});
it("finds cards that fit a color identity", async () => {
  expect(await names({ identity: ["B"], type: "creature" })).toEqual([
    "Half Angel",
    "Sewer Friend",
  ]);
  expect(await names({ identity: [], name: "friend" })).toEqual([
    "Planes Friend",
  ]);
  expect(await names({ identity: ["U"], name: "vault" })).toEqual([]);
});
it("filters by mana value, including zero", async () => {
  expect(await names({ name: "ring", maxManaValue: 0 })).toEqual([
    "A Big Ring",
  ]);
  expect(
    await names({ name: "ring", minManaValue: 2, maxManaValue: 3 }),
  ).toEqual(["Ring"]);
});
it("finds commanders by the rules, not just by being legendary", async () => {
  expect(await search({ commander: true })).toMatchObject({ total: 3 });
  expect(await names({ commander: true })).toEqual([
    "Half Angel",
    "Planes Friend",
    "Sea Friend",
  ]);
});
it("hides banned cards unless asked, and never shows tokens or melded cards", async () => {
  expect(await names({ name: "lotus" })).toEqual([]);
  expect(await names({ name: "lotus", includeNotLegal: true })).toEqual([
    "Banned Lotus",
  ]);
  expect(await names({ name: "token", includeNotLegal: true })).toEqual([]);
  expect(await names({ name: "whole angel", includeNotLegal: true })).toEqual(
    [],
  );
});
it.each([false, true])(
  "splits results into pages without gaps (commander: %s)",
  async (commander) => {
    const all = await names({ commander });
    const paged: string[] = [];
    for (let offset = 0; offset < all.length; offset += 2) {
      const page = await search({ commander, limit: 2, offset });
      expect(page.total).toBe(all.length);
      paged.push(...page.cards.map((card) => card.name));
    }
    expect(paged).toEqual(all);
    expect(await search({ commander, offset: 500 })).toEqual({
      total: all.length,
      cards: [],
    });
  },
);
it("shows the newest released printing, preferring English and paper", async () => {
  const [ring] = (await search({ name: "ring" })).cards;
  if (!ring?.printing) throw new Error("No printing");
  const add = (n: number, change: Partial<typeof printings.$inferInsert>) =>
    db.insert(printings).values({
      ...ring.printing,
      snapshotId: ring.snapshotId,
      oracleId: cardId("Ring"),
      scryfallId: `00000000-0000-4000-8000-00000000000${n}`,
      setCode: "new",
      collectorNumber: `${n}`,
      ...change,
    } as typeof printings.$inferInsert);
  await add(1, { releasedAt: "2026-02-01", games: ["paper"] });
  await add(2, { releasedAt: "2026-03-01", games: ["paper"] });
  await add(3, { releasedAt: "2026-04-01", games: ["arena"] });
  await add(4, { releasedAt: "2026-05-01", games: ["paper"], language: "ja" });
  expect(
    (await search({ name: "ring" })).cards[0]?.printing?.collectorNumber,
  ).toBe("2");
});

it("shows a regular printing rather than a newer special one", async () => {
  const [base] = await db
    .select()
    .from(printings)
    .where(eq(printings.oracleId, cardId("Old Relic")));
  if (!base) throw new Error("No printing");
  const add = (
    n: number,
    setCode: string,
    setName: string,
    collectorNumber: string,
    releasedAt: string,
  ) => ({
    ...base,
    scryfallId: `00000000-0000-4000-8000-00000000050${n}`,
    setCode,
    setName,
    collectorNumber,
    releasedAt,
  });
  await db
    .insert(printings)
    .values([
      add(1, "new", "New Set", "9", "2026-02-01"),
      add(2, "new", "New Set", "10", "2026-02-01"),
      add(3, "new", "New Set", "1s", "2026-02-01"),
      add(4, "sld", "Secret Lair Drop", "1", "2026-03-01"),
      add(5, "pnew", "New Set Promos", "1", "2026-03-01"),
    ]);
  const { cards } = await search({ name: "old relic" });
  expect(cards[0]?.printing).toMatchObject({
    setCode: "new",
    collectorNumber: "9",
  });
});

it("puts the newest cards first when asked, but the closest names before them", async () => {
  expect((await names({ includeUpcoming: true, sort: "newest" }))[0]).toBe(
    "Future Relic",
  );
  const byName = await names({ name: "a" });
  const [closest] = byName;
  expect((await names({ name: closest, sort: "newest" }))[0]).toBe(closest);
});
