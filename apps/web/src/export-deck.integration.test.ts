import {
  createDeck,
  type Deck,
  DeckConflictError,
  localUser,
  readDeck,
  setBuildLimits,
  setConstraints,
} from "@arcanum/db";
import {
  addTestCatalog,
  cardId,
  createTestDatabase,
  printingId,
} from "@arcanum/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { attachment, exportDeck, readBackup } from "./export-deck.ts";

const database = await createTestDatabase();
const { db } = database;
afterAll(() => database.close());

let ownerId: string;
let deck: Deck;
beforeAll(async () => {
  await addTestCatalog(db, [
    {
      name: "Boss, the Big",
      typeLine: "Legendary Creature — Goblin",
      colors: ["R"],
    },
    { name: "+2 Mace" },
    { name: "Hazmat Suit (Used)" },
    { name: "Day // Night" },
    { name: "Lim-Dûl's Vault" },
    {
      name: "Cat",
      typeLine: "Legendary Creature — Cat",
      oracleText: "Companion — Anything.",
    },
    { name: "Bolt", alsoIn: [{ set: "old", number: "7" }] },
  ]);
  ownerId = await localUser(db);
  const id = (name: string) => cardId(name);
  const made = await createDeck(db, ownerId, "Déck: 1/2", {
    commanders: [id("Boss, the Big")],
    companion: id("Cat"),
    cards: [
      "+2 Mace",
      "Hazmat Suit (Used)",
      "Day // Night",
      "Lim-Dûl's Vault",
    ].map((name, n) => ({ oracleId: id(name), quantity: n + 1 })),
    chosenColors: { [id("Boss, the Big")]: "W" },
    theme: "tokens",
  });
  deck = await setConstraints(
    db,
    { ownerId, deckId: made.id, expectedRevision: made.revision },
    [
      { oracleId: id("Day // Night"), kind: "require", quantity: 3 },
      { oracleId: id("Bolt"), kind: "exclude" },
    ],
  );
  deck = await setBuildLimits(
    db,
    { ownerId, deckId: deck.id, expectedRevision: deck.revision },
    { budgetUsd: 49.5, bracket: 3 },
  );
});
const sorted = (content: Deck["content"]) => ({
  ...content,
  cards: [...content.cards].sort((a, b) =>
    a.oracleId.localeCompare(b.oracleId),
  ),
});

it("writes text that reads back as the same deck", async () => {
  const { body } = exportDeck(deck, "text");
  expect(body).toBe(
    "Commander\n1 Boss, the Big\n\nCompanion\n1 Cat\n\nDeck\n1 +2 Mace\n3 Day // Night\n2 Hazmat Suit (Used)\n4 Lim-Dûl's Vault\n",
  );
  const { content, problems } = await readDeck(db, body);
  expect(problems).toEqual([]);
  expect(
    // A plain list has no place for these.
    sorted({
      ...content,
      chosenColors: deck.content.chosenColors,
      theme: "tokens",
    }),
  ).toEqual(sorted(deck.content));
});

it("writes a CSV with locks and no formulas", () => {
  const { body } = exportDeck(deck, "csv");
  expect(body).toContain("\r\n3,Day // Night,Deck,Artifact,1,yes,");
  expect(body).toContain("\r\n1,'+2 Mace,Deck,");
  expect(body).toContain('"Boss, the Big",Commander');
});

it("restores a backup with everything but history", async () => {
  const backup = readBackup(exportDeck(deck, "backup").body);
  if ("error" in backup) throw new Error(backup.error);
  const restored = await createDeck(
    db,
    ownerId,
    backup.name,
    backup.content,
    backup.constraints,
    backup.limits,
  );
  expect(restored).toMatchObject({
    name: deck.name,
    content: deck.content,
    constraints: deck.constraints,
    limits: { budgetUsd: 49.5, bracket: 3 },
    version: 1,
  });
  expect(backup.names.get(cardId("Bolt"))).toBe("Bolt");
});

it("opens older backups, and themes we do not know", () => {
  const { theme, limits, ...older } = JSON.parse(
    exportDeck(deck, "backup").body,
  );
  expect(theme).toBe("tokens");
  expect(limits).toEqual({ budgetUsd: 49.5, bracket: 3 });
  for (const file of [older, { ...older, theme: "from-the-future" }])
    expect(readBackup(JSON.stringify(file))).toMatchObject({
      limits: {},
      content: { theme: undefined, commanders: deck.content.commanders },
    });
});

it("refuses damaged, foreign and contradictory backups", async () => {
  const good = JSON.parse(exportDeck(deck, "backup").body);
  const read = (change: object) =>
    readBackup(JSON.stringify({ ...good, ...change }));
  expect(readBackup("{oops")).toEqual({
    error: "This backup is damaged: it is not valid JSON.",
  });
  expect(read({ formatVersion: 2 })).toMatchObject({
    error: expect.stringContaining("newer version"),
  });
  expect(read({ format: "other" })).toHaveProperty("error");
  expect(
    read({ cards: [{ oracleId: cardId("Bolt"), quantity: -1 }] }),
  ).toHaveProperty("error");
  expect(
    read({ constraints: [good.constraints[0], good.constraints[0]] }),
  ).toHaveProperty("error");
  // An edited file must not get around a lock.
  const broken = read({ cards: [] });
  if ("error" in broken) throw new Error(broken.error);
  await expect(
    createDeck(db, ownerId, "x", broken.content, broken.constraints),
  ).rejects.toThrow(DeckConflictError);
});

it("shows cards that left the catalog instead of dropping them", () => {
  const cards = new Map(deck.cards);
  cards.delete(cardId("Day // Night"));
  expect(exportDeck({ ...deck, cards }, "text").body).toContain(
    `// 3 card no longer in the catalog (${cardId("Day // Night")})`,
  );
});

it("makes safe file names", () => {
  expect(exportDeck(deck, "text").fileName).toBe("Déck 1 2.txt");
  expect(exportDeck({ ...deck, name: "../\r\n" }, "csv").fileName).toBe(
    "deck.csv",
  );
  expect(attachment("Dé'ck.txt")).toBe(
    `attachment; filename="D_'ck.txt"; filename*=UTF-8''D%C3%A9%27ck.txt`,
  );
});

it("keeps the versions the player picked, in every format", async () => {
  const bolt = cardId("Bolt");
  const picked = await createDeck(db, ownerId, "Versions", {
    commanders: [],
    cards: [{ oracleId: bolt, quantity: 1 }],
    printings: { [bolt]: printingId("Bolt", "old") },
  });
  const { body } = exportDeck(picked, "text");
  expect(body).toBe("Deck\n1 Bolt (OLD) 7\n");
  const printings = { [bolt]: printingId("Bolt", "old") };
  expect((await readDeck(db, body)).content).toMatchObject({ printings });
  expect(readBackup(exportDeck(picked, "backup").body)).toMatchObject({
    content: { printings },
  });
  expect(exportDeck(picked, "csv").body).toContain(",OLD,7");
});
