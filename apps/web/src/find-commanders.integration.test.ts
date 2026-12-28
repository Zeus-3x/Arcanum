import { cardTags, importCollection, localUser } from "@arcanum/db";
import {
  addTestCatalog,
  cardId,
  createTestDatabase,
} from "@arcanum/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  commanderQuery,
  explainCommander,
  findCommanders,
} from "./find-commanders.ts";

const database = await createTestDatabase();
const { db } = database;
afterAll(() => database.close());
let ownerId: string;

const ask = (query: object, owner: string | undefined = ownerId) =>
  findCommanders(db, owner, commanderQuery.parse({ card: [], ...query }));
async function found(query: object) {
  const result = await ask(query);
  if ("message" in result) throw new Error(result.message);
  return result.commanders.map(({ name, why }) => [name, ...why]);
}

beforeAll(async () => {
  const legend = "Legendary Creature — Human";
  await addTestCatalog(db, [
    { name: "Smith", typeLine: legend, colors: ["R"], usd: "2.00" },
    { name: "Drainer", typeLine: legend, colors: ["B"] },
    { name: "Nobody", typeLine: legend, colors: ["W", "B"] },
    { name: "Sword", typeLine: "Artifact — Equipment" },
    { name: "Altar", typeLine: "Enchantment", colors: ["B"] },
    { name: "Banned", legality: "banned" },
    ...Array.from({ length: 40 }, (_, n) => ({
      name: `Filler ${n}`,
      typeLine: "Instant",
    })),
  ]);
  ownerId = await localUser(db);
  expect(await ask({})).toEqual({
    message: "Suggestions need card tags, which have not been downloaded yet.",
  });
  await db.insert(cardTags).values([
    { oracleId: cardId("Smith"), tags: ["synergy-equipment"] },
    { oracleId: cardId("Drainer"), tags: ["blood-artist-ability"] },
    { oracleId: cardId("Altar"), tags: ["sacrifice-outlet-creature"] },
  ]);
});

it("explains why commanders go with a card, a theme and each other", async () => {
  expect(await found({ card: [cardId("Sword")] })).toEqual([
    ["Smith", "Rewards equipment, which suits Sword."],
  ]);
  expect(
    await found({ card: [cardId("Altar")], theme: "aristocrats" }),
  ).toEqual([
    [
      "Drainer",
      "Rewards sacrificing creatures, which suits Altar.",
      "Fits the theme Aristocrats.",
    ],
  ]);
  // Cards that fit in the same way share a sentence.
  expect(
    explainCommander(
      ["Altar", "Knife"].map((oracleId) => ({
        kind: "card",
        oracleId,
        links: [{ plan: "tokens", commander: "supplies", card: "rewards" }],
        tags: [],
      })),
      (id) => id,
    ),
  ).toEqual(["Helps with tokens, which suits Altar and Knife."]);
  const { commanders } = (await ask({ theme: "voltron" })) as {
    commanders: object[];
  };
  expect(commanders).toMatchObject([{ name: "Smith", usd: 2, owned: 0 }]);
});

it("says when nothing goes with the request", async () => {
  expect(await ask({ card: [cardId("Filler 1")] })).toMatchObject({
    note: "No commander has a clear link to this. These allow the colors.",
    commanders: { length: 3 },
  });
  expect(await ask({ card: [cardId("Altar")], identity: "R" })).toHaveProperty(
    "message",
  );
  expect(await ask({ card: [cardId("Banned", "banned")] })).toEqual({
    message: "One of your cards cannot be in a paper Commander deck.",
  });
});

it("finds commanders for the player's own cards", async () => {
  const text = "Name,Set code,Collector number,Quantity\n".concat(
    ["Altar", "Drainer", "Filler 1"]
      .map((name) => `${name},tst,${name}|legal|normal,1`)
      .join("\n"),
  );
  await importCollection(db, ownerId, {
    fileName: "cards.csv",
    text,
    includeLists: true,
    replace: true,
    expectedCopies: 3,
  });
  expect(await found({ collection: "true" })).toEqual([
    ["Drainer", "1 of your cards fits, mostly for sacrificing creatures."],
  ]);
  expect(await found({ owned: "true", theme: "voltron" })).toEqual([
    ["Drainer"],
  ]);
});

it("refuses a request that makes no sense", () => {
  for (const wrong of [
    { card: ["Sword"] },
    { card: Array.from({ length: 6 }, () => cardId("Sword")) },
    { card: [], theme: "chaos" },
    { card: [], identity: "X" },
    { card: [], other: "true" },
  ])
    expect(commanderQuery.safeParse(wrong).success).toBe(false);
});
