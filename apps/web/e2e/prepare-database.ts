import { cardTags, connect, databaseUrl, rulings } from "@arcanum/db";
import { applyMigrations } from "@arcanum/db/migrate";
import { addTestCatalog, cardId, recreateTemplate } from "@arcanum/db/testing";

await recreateTemplate(databaseUrl());
await applyMigrations();
const db = connect();
await addTestCatalog(db, [
  {
    name: "Goblin Boss",
    typeLine: "Legendary Creature — Goblin",
    colors: ["R"],
    usd: "2.00",
    tcgplayerId: 33,
  },
  {
    name: "Pixie Queen",
    typeLine: "Legendary Creature — Faerie",
    colors: ["U"],
  },
  { name: "Mountain", typeLine: "Basic Land — Mountain", colors: ["R"] },
  { name: "Bolt", typeLine: "Instant", colors: ["R"], manaCost: "{R}" },
  { name: "Counter", typeLine: "Instant", colors: ["U"] },
  { name: "Future Relic", legality: "not_legal", releasedAt: "2999-01-01" },
  {
    name: "Loyal Otter",
    typeLine: "Legendary Creature — Otter",
    colors: ["R"],
    keywords: ["Companion"],
    oracleText: "Companion — Your deck is nice. (Reminder.)",
  },
  {
    name: "Ring",
    oracleText: "Add two mana.",
    usd: "12.50",
    tcgplayerId: 11,
    alsoIn: [{ set: "old", number: "7", usd: "30.00", tcgplayerId: 22 }],
  },
  ...Array.from({ length: 70 }, (_, n) => ({
    name: `Relic ${String(n).padStart(2, "0")}`,
  })),
]);
await db.insert(rulings).values({
  oracleId: cardId("Ring"),
  position: 0,
  source: "wotc",
  publishedAt: "2020-01-02",
  comment: "The ring is round.",
});
await db.insert(cardTags).values([
  { oracleId: cardId("Ring"), tags: ["mana-rock", "ramp"] },
  { oracleId: cardId("Bolt"), tags: ["spot-removal"] },
]);
await db.$client.end();
