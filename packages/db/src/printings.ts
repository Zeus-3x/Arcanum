import { and, desc, eq, inArray, isNotNull, sql, sum } from "drizzle-orm";
import type { Card } from "./find-cards.ts";
import type { Database, Transaction } from "./index.ts";
import { catalogSnapshots, collectionItems, printings } from "./schema.ts";

export type Printing = typeof printings.$inferSelect;

const published = and(
  eq(catalogSnapshots.id, printings.snapshotId),
  eq(catalogSnapshots.status, "published"),
);

/** Published printings by Scryfall ID. IDs that are not in the catalog are left out. */
export async function findPrintings(
  db: Database | Transaction,
  ids: Iterable<string>,
): Promise<Map<string, Printing>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return new Map();
  const rows = await db
    .select({ printing: printings })
    .from(printings)
    .innerJoin(catalogSnapshots, published)
    .where(inArray(printings.scryfallId, wanted));
  return new Map(rows.map(({ printing }) => [printing.scryfallId, printing]));
}

/** Published printings of these cards in these sets. */
export async function findPrintingsBySet(
  db: Database,
  wanted: readonly { oracleId: string; set: string }[],
): Promise<Printing[]> {
  if (wanted.length === 0) return [];
  const rows = await db
    .select({ printing: printings })
    .from(printings)
    .innerJoin(catalogSnapshots, published)
    .where(
      and(
        inArray(
          printings.oracleId,
          wanted.map(({ oracleId }) => oracleId),
        ),
        inArray(
          printings.setCode,
          wanted.map(({ set }) => set),
        ),
      ),
    );
  return rows.map(({ printing }) => printing);
}

/** The versions a player picked, by Oracle ID. Any that have left the catalog are missing. */
export async function chosenPrintings(
  db: Database | Transaction,
  chosen: Readonly<Record<string, string>> = {},
): Promise<Map<string, Printing>> {
  const found = await findPrintings(db, Object.values(chosen));
  return new Map(
    [...found.values()].map((printing) => [printing.oracleId, printing]),
  );
}

/** Every paper version of a card, newest first, or online ones if it was never printed. */
export async function cardPrintings(
  db: Database,
  oracleId: string,
): Promise<Printing[]> {
  const rows = await db
    .select({ printing: printings })
    .from(printings)
    .innerJoin(catalogSnapshots, published)
    .where(eq(printings.oracleId, oracleId))
    .orderBy(
      desc(printings.releasedAt),
      printings.setCode,
      sql`length(${printings.collectorNumber})`,
      printings.collectorNumber,
      printings.language,
    );
  const all = rows.map(({ printing }) => printing);
  const paper = all.filter(({ games }) => games.includes("paper"));
  return paper.length > 0 ? paper : all;
}

/** Copies a player owns of each version of a card, by Scryfall ID. Proxies are not counted. */
export async function ownedVersions(
  db: Database,
  ownerId: string,
  oracleId: string,
): Promise<Map<string, number>> {
  const rows = await db
    .select({
      id: collectionItems.printingId,
      copies: sum(collectionItems.quantity).mapWith(Number),
    })
    .from(collectionItems)
    .where(
      and(
        eq(collectionItems.ownerId, ownerId),
        eq(collectionItems.oracleId, oracleId),
        eq(collectionItems.proxy, false),
        isNotNull(collectionItems.printingId),
      ),
    )
    .groupBy(collectionItems.printingId);
  return new Map(
    rows.flatMap(({ id, copies }) => (id ? [[id, copies] as const] : [])),
  );
}

/** One version of each card that the player owns, by Oracle ID: the one they have most of. */
export async function ownedPrintings(
  db: Database,
  ownerId: string,
  page: Card[],
): Promise<Map<string, Printing>> {
  if (page.length === 0) return new Map();
  const rows = await db
    .select({
      oracleId: collectionItems.oracleId,
      id: collectionItems.printingId,
    })
    .from(collectionItems)
    .where(
      and(
        eq(collectionItems.ownerId, ownerId),
        eq(collectionItems.proxy, false),
        inArray(
          collectionItems.oracleId,
          page.map((card) => card.oracleId),
        ),
      ),
    )
    .groupBy(collectionItems.oracleId, collectionItems.printingId)
    .orderBy(desc(sum(collectionItems.quantity)), collectionItems.printingId);
  const most: Record<string, string> = {};
  for (const { oracleId, id } of rows) if (id) most[oracleId] ??= id;
  return chosenPrintings(db, most);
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
