import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import {
  type CollectionInput,
  clearCollection,
  collectionSummary,
  importCollection,
  ownedCounts,
  PreviewChangedError,
  previewCollection,
} from "./collection.ts";
import { collectionItems, printings, users } from "./schema.ts";
import { searchCards } from "./search-cards.ts";
import { addTestCatalog, cardId, printingId } from "./test-cards.ts";
import { createTestDatabase } from "./testing.ts";

const database = await createTestDatabase();
const { db } = database;
afterAll(() => database.close());

let ownerId: string;
const newUser = async () => {
  const [user] = await db.insert(users).values({}).returning();
  if (!user) throw new Error("No user");
  return user.id;
};
beforeAll(async () => {
  await addTestCatalog(db, [
    { name: "Ring" },
    { name: "Boots" },
    { name: "Day // Night" },
    { name: "+2 Mace" },
  ]);
  const [base] = await db
    .select()
    .from(printings)
    .where(eq(printings.scryfallId, printingId("Ring")));
  if (!base) throw new Error("No printing");
  const printing = (
    n: number,
    name: string,
    collectorNumber: string,
    language = "en",
  ) => ({
    ...base,
    scryfallId: `00000000-0000-4000-8000-00000000000${n}`,
    oracleId: cardId(name),
    setCode: "abc",
    setName: "Alpha Set",
    collectorNumber,
    language,
  });
  await db
    .insert(printings)
    .values([
      printing(1, "Ring", "1"),
      printing(2, "Ring", "1★"),
      printing(3, "Boots", "2"),
      printing(4, "Boots", "2", "ja"),
      printing(5, "Day // Night", "3"),
    ]);
});
beforeEach(async () => {
  ownerId = await newUser();
});

const P = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const file = (text: string, includeLists = false): CollectionInput => ({
  fileName: "test.csv",
  text,
  includeLists,
});
const preview = (text: string, includeLists = false) =>
  previewCollection(db, ownerId, file(text, includeLists));
async function load(text: string, replace = true) {
  const { copies } = await preview(text);
  await importCollection(db, ownerId, {
    ...file(text),
    replace,
    expectedCopies: copies,
  });
}
const items = () =>
  db
    .select()
    .from(collectionItems)
    .where(eq(collectionItems.ownerId, ownerId))
    .orderBy(collectionItems.id);
const owned = async (name: string) =>
  (await ownedCounts(db, ownerId, [cardId(name)])).get(cardId(name)) ?? 0;

it("matches by ID, then set and number, then name, without guessing printings", async () => {
  const text = [
    "Name,Set code,Collector number,Quantity,Scryfall ID,Purchase price",
    `Ring,ABC,1,2,${P(2)},0.5`,
    "ring,abc,1★,1,,",
    "Night?,ABC,3,1,,",
    "Day,Alpha Set,3,1,,",
    "Day,ABC,,1,,",
    "Ring,ABC,,1,,",
    "Boots,ABC,2,1,,",
    "Boots,,,1,,",
    "Boots,ABC,99,1,,",
    ",ABC,1,1,,",
    ",ABC,77,1,,",
    "Rign,,,1,,",
    `Boots,,,1,${P(1)},`,
  ].join("\n");
  const result = await preview(text);
  expect(result.problems.map(({ line, reason }) => [line, reason])).toEqual([
    [4, "ABC 3 is Day // Night, not Night?"],
    [12, "There is no single card numbered 77 in ABC"],
    [13, 'There is no card named "Rign"'],
  ]);
  expect(result.notes.map((note) => note.line)).toEqual([7, 10, 14]);
  expect(result).toMatchObject({ copies: 11, differentCards: 3 });
  await load(text);
  expect((await items()).map((item) => item.printingId)).toEqual([
    P(2),
    P(2),
    P(5),
    P(5),
    null,
    null,
    null,
    null,
    P(1),
    P(1),
  ]);
  expect((await items()).map((item) => item.purchasePrice).slice(0, 2)).toEqual(
    ["0.5", null],
  );
});

it("replaces or adds, and warns about a file that was already imported", async () => {
  await load("2 Ring");
  expect((await preview("2 Ring")).alreadyImported).toBe(true);
  expect((await preview("1 Ring")).alreadyImported).toBe(false);
  await load("3 Ring\n1 Boots", false);
  expect(await owned("Ring")).toBe(5);
  await load("1 Boots");
  expect(await owned("Ring")).toBe(0);
  expect((await preview("2 Ring")).alreadyImported).toBe(false);
  expect(await collectionSummary(db, ownerId)).toMatchObject({
    copies: 1,
    differentCards: 1,
    imports: [{ replaced: true, copies: 1 }, {}, {}],
  });
});

it("leaves out lists and decks unless asked, and does not count proxies as owned", async () => {
  const text =
    "Name,Quantity,Binder Type,Proxy\nRing,1,binder,false\nRing,4,binder,true\nBoots,1,list,false";
  expect(await preview(text)).toMatchObject({
    copies: 5,
    skippedRows: 1,
    proxies: 4,
  });
  expect(await preview(text, true)).toMatchObject({
    copies: 6,
    skippedRows: 0,
  });
  await load(text);
  expect(await owned("Ring")).toBe(1);
  expect(await collectionSummary(db, ownerId)).toMatchObject({
    copies: 1,
    proxies: 4,
  });
});

it("saves nothing when something goes wrong", async () => {
  await load("2 Ring");
  const attempt = (text: string, expectedCopies: number) =>
    importCollection(db, ownerId, {
      ...file(text),
      replace: true,
      expectedCopies,
    });
  await expect(attempt("1 Boots", 9)).rejects.toThrow(PreviewChangedError);
  await expect(attempt("1 Rign", 0)).rejects.toThrow("no cards");
  await expect(attempt('Name\n"Boots', 1)).rejects.toThrow("never closed");
  await expect(attempt(`Name,Condition\nBoots,a\0b`, 1)).rejects.toThrow();
  expect(await owned("Ring")).toBe(2);
});

it("keeps collections private, and searches only owned cards", async () => {
  await load("2 Ring\n1 +2 Mace");
  const stranger = await newUser();
  expect(await ownedCounts(db, stranger, [cardId("Ring")])).toEqual(new Map());
  const names = async (ownedBy: string) =>
    (await searchCards(db, { ownedBy, limit: 9, offset: 0 })).cards.map(
      (card) => card.name,
    );
  expect(await names(ownerId)).toEqual(["+2 Mace", "Ring"]);
  expect(await names(stranger)).toEqual([]);
  await clearCollection(db, stranger);
  expect(await owned("Ring")).toBe(2);
  await clearCollection(db, ownerId);
  expect(await collectionSummary(db, ownerId)).toMatchObject({
    copies: 0,
    imports: [],
  });
});

it("imports a file with the columns the player chose", async () => {
  const input = {
    fileName: "kort.csv",
    text: "Kort,Antal\nRing,2\nBoots,1",
    includeLists: false,
  };
  const owner = await newUser();
  expect(await previewCollection(db, owner, input)).toMatchObject({
    needsColumns: true,
    copies: 0,
  });
  const columns = { hasHeader: true, at: { name: 0, quantity: 1 } };
  await importCollection(db, owner, {
    ...input,
    columns,
    replace: true,
    expectedCopies: 3,
  });
  expect(await ownedCounts(db, owner, [cardId("Ring")])).toEqual(
    new Map([[cardId("Ring"), 2]]),
  );
});
