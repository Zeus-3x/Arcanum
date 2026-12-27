import { eq } from "drizzle-orm";
import { afterAll, expect, it } from "vitest";
import { cheapestUsd } from "./prices.ts";
import { printings } from "./schema.ts";
import { addTestCatalog, cardId, createTestDatabase } from "./testing.ts";

const database = await createTestDatabase();
const { db } = database;
afterAll(() => database.close());

it("finds the cheapest price in any printing and finish, and leaves out unknown ones", async () => {
  await addTestCatalog(db, [
    { name: "Ring", usd: "9.50" },
    { name: "Shiny", usd: "10.00" },
    { name: "Priceless" },
  ]);
  const [ring] = await db
    .select()
    .from(printings)
    .where(eq(printings.oracleId, cardId("Ring")));
  if (!ring) throw new Error("No printing");
  await db.insert(printings).values({
    ...ring,
    scryfallId: cardId("another Ring"),
    collectorNumber: "2",
    prices: { usd: "10.25", usd_foil: null, eur: "0.10" },
  });
  await db
    .update(printings)
    .set({ prices: { usd: null, usd_foil: "3.00", usd_etched: "20.00" } })
    .where(eq(printings.oracleId, cardId("Shiny")));
  const ids = ["Ring", "Shiny", "Priceless"].map((name) => cardId(name));
  expect(await cheapestUsd(db, ids)).toEqual(
    new Map([
      [cardId("Ring"), 9.5],
      [cardId("Shiny"), 3],
    ]),
  );
  expect(await cheapestUsd(db, [])).toEqual(new Map());
});
