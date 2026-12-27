import { type Color, canBeCommander } from "@arcanum/core";
import {
  and,
  count,
  desc,
  eq,
  inArray,
  notInArray,
  type SQL,
  sql,
} from "drizzle-orm";
import { type Card, NOT_DECK_CARDS } from "./find-cards.ts";
import type { Database } from "./index.ts";
import {
  cards,
  catalogSnapshots,
  collectionItems,
  printings,
} from "./schema.ts";

export type Printing = typeof printings.$inferSelect;

export interface CardSearch {
  /** Words that must all be in the name. Case, accents and punctuation do not matter. */
  name?: string | undefined;
  /** Whole words that must all be in the type line, such as "legendary elf". */
  type?: string | undefined;
  /** A phrase in the rules text of one face. */
  text?: string | undefined;
  /** Only cards that fit in a deck of these colors. An empty list means colorless. */
  identity?: readonly Color[] | undefined;
  minManaValue?: number | undefined;
  maxManaValue?: number | undefined;
  /** Only cards that can be a commander on their own. */
  commander?: boolean | undefined;
  /** Also show cards that are not out yet, which are usually not legal until then. */
  includeUpcoming?: boolean | undefined;
  /** Also show banned cards and cards that no Commander deck can use. */
  includeNotLegal?: boolean | undefined;
  /** Only cards this player owns. */
  ownedBy?: string | undefined;
  limit: number;
  offset: number;
}

export interface CardSearchResult {
  /** Matches on every page. */
  total: number;
  /** `printing` is the newest one, preferring English and paper. */
  cards: (Card & { printing: Printing | null })[];
}

/** Lowercase, without accents or apostrophes, and with other punctuation as spaces. */
const fold = (value: SQL) =>
  sql<string>`trim(regexp_replace(regexp_replace(lower(unaccent(${value})), '[''’]', '', 'g'), '[^a-z0-9+]+', ' ', 'g'))`;

/** Searches the published catalog. Reads every card, which takes well under 0.2 seconds. */
export async function searchCards(
  db: Database,
  search: CardSearch,
): Promise<CardSearchResult> {
  const { name, type, text, identity, minManaValue, maxManaValue } = search;
  const foldedName = fold(sql`${cards.name}`);
  const query = fold(sql`${name ?? ""}::text`);
  const where = and(
    eq(catalogSnapshots.status, "published"),
    notInArray(cards.layout, NOT_DECK_CARDS),
    // Combined meld cards, as in isMeldResult.
    sql`not (${cards.layout} = 'meld' and ${cards.faces}->0->>'oracleText' !~* '\\mmelds?\\M')`,
    search.includeNotLegal
      ? undefined
      : search.includeUpcoming
        ? sql`(${cards.legalities}->>'commander' = 'legal' or (${cards.legalities}->>'commander' = 'not_legal' and ${cards.releasedAt} > current_date))`
        : sql`${cards.legalities}->>'commander' = 'legal'`,
    name
      ? sql`not exists (select from unnest(string_to_array(${query}, ' ')) word where strpos(${foldedName}, word) = 0)`
      : undefined,
    // Whole words, so "rat" does not find every Pirate.
    type
      ? sql`regexp_split_to_array(lower(unaccent(${cards.typeLine})), '\\s+') @> regexp_split_to_array(lower(unaccent(trim(${type}::text))), '\\s+')`
      : undefined,
    text
      ? sql`exists (select from jsonb_array_elements(${cards.faces}) face where strpos(lower(face->>'oracleText'), lower(${text}::text)) > 0)`
      : undefined,
    identity
      ? sql`${cards.colorIdentity} <@ ${sql.param([...identity])}::text[]`
      : undefined,
    search.ownedBy
      ? sql`exists (select from ${collectionItems} where ${collectionItems.ownerId} = ${search.ownedBy} and ${collectionItems.oracleId} = ${cards.oracleId} and not ${collectionItems.proxy})`
      : undefined,
    minManaValue === undefined
      ? undefined
      : sql`${cards.manaValue} >= ${minManaValue}`,
    maxManaValue === undefined
      ? undefined
      : sql`${cards.manaValue} <= ${maxManaValue}`,
    // Narrows the list. canBeCommander makes the real decision below.
    search.commander
      ? sql`(${cards.typeLine} like '%Legendary%' or ${cards.faces}->0->>'oracleText' like '%can be your commander%')`
      : undefined,
  );
  const closestName = name
    ? [
        desc(sql`${foldedName} = ${query}`),
        desc(sql`starts_with(${foldedName}, ${query})`),
        desc(sql`strpos(' ' || ${foldedName}, ' ' || ${query}) > 0`),
      ]
    : [];
  const matching = () =>
    db
      .select({ card: cards })
      .from(cards)
      .innerJoin(catalogSnapshots, eq(catalogSnapshots.id, cards.snapshotId))
      .where(where)
      .orderBy(...closestName, sql`lower(${cards.name})`, cards.oracleId);

  let total: number;
  let page: Card[];
  if (search.commander) {
    const all = (await matching())
      .map((row) => row.card)
      .filter(canBeCommander);
    total = all.length;
    page = all.slice(search.offset, search.offset + search.limit);
  } else {
    const [rows, [counted]] = await Promise.all([
      matching().limit(search.limit).offset(search.offset),
      db
        .select({ total: count() })
        .from(cards)
        .innerJoin(catalogSnapshots, eq(catalogSnapshots.id, cards.snapshotId))
        .where(where),
    ]);
    total = counted?.total ?? 0;
    page = rows.map((row) => row.card);
  }
  const newest = await newestPrintings(db, page);
  return {
    total,
    cards: page.map((card) => ({
      ...card,
      printing: newest.get(card.oracleId) ?? null,
    })),
  };
}

/** Sets made for collectors. Their cards often have other art, frames and even names. */
const SPECIAL_SETS =
  "secret lair|promo|play network|judge|championship|convention|festival|the list|masterpiece|inventions|invocations|archive|special guests";

/**
 * The newest released printing of each card, preferring English, paper and a regular set, so that cards look
 * the way players know them. All cards must be from one snapshot.
 */
export async function newestPrintings(
  db: Database,
  page: Card[],
): Promise<Map<string, Printing>> {
  const [first] = page;
  if (!first) return new Map<string, Printing>();
  const rows = await db
    .selectDistinctOn([printings.oracleId])
    .from(printings)
    .where(
      and(
        eq(printings.snapshotId, first.snapshotId),
        inArray(
          printings.oracleId,
          page.map((card) => card.oracleId),
        ),
      ),
    )
    .orderBy(
      printings.oracleId,
      desc(sql`${printings.language} = 'en'`),
      desc(sql`'paper' = any(${printings.games})`),
      // A reprint that is not out yet comes last.
      sql`${printings.releasedAt} > current_date`,
      sql`${printings.setName} ~* ${SPECIAL_SETS} or ${printings.setCode} ~ '^sl[a-z]$'`,
      desc(printings.releasedAt),
      printings.setCode,
      // Regular versions come first in a set. Showcase and foil-only ones have higher numbers or a letter.
      sql`${printings.collectorNumber} !~ '^[0-9]+$'`,
      sql`length(${printings.collectorNumber})`,
      printings.collectorNumber,
    );
  return new Map(rows.map((row) => [row.oracleId, row]));
}
