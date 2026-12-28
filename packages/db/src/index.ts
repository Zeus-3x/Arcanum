import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";

export * from "./accounts.ts";
export { findCandidates } from "./candidates.ts";
export { findCardTags, hasCardTags } from "./card-tags.ts";
export * from "./collection.ts";
export {
  type Combo,
  combosNear,
  combosToPlan,
  findCombos,
  hasCombos,
  twoCardCombos,
} from "./combos.ts";
export * from "./decks.ts";
export {
  type Card,
  catalogDate,
  findCardsById,
  findCardsByName,
} from "./find-cards.ts";
export { localUser } from "./local-user.ts";
export { cheapestUsd, tcgplayerProducts, usdOf } from "./prices.ts";
export {
  cardPrintings,
  chosenPrintings,
  findPrintings,
  newestPrintings,
  ownedVersions,
  type Printing,
} from "./printings.ts";
export { type ReadDeck, readDeck } from "./read-deck.ts";
export { cardRulings, type Ruling } from "./rulings.ts";
export * from "./schema.ts";
export {
  type CardSearch,
  type CardSearchResult,
  searchCards,
} from "./search-cards.ts";

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url)
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  return url;
}

/** Call `db.$client.end()` when finished. */
export function connect(url = databaseUrl()) {
  return drizzle({
    client: new Pool({ connectionString: url }),
    schema,
    casing: "snake_case",
  });
}

export type Database = ReturnType<typeof connect>;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
