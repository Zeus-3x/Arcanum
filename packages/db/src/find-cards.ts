import { normalizeCardName } from "@arcanum/core";
import { and, eq, inArray, notInArray, or, type SQL, sql } from "drizzle-orm";
import type { Database, Transaction } from "./index.ts";
import { cards, catalogSnapshots } from "./schema.ts";

export type Card = typeof cards.$inferSelect;

/** Layouts of game pieces that are never in a deck. */
export const NOT_DECK_CARDS = [
  "token",
  "double_faced_token",
  "emblem",
  "art_series",
  "front_card",
];
const LEGALITY_ORDER = ["legal", "banned", "not_legal"];

/**
 * Finds published cards by full name or front-face name. The result is keyed by normalized name.
 * If several cards share a name, one that Commander allows wins.
 *
 * Some lists write a card with the same art on both sides as "Sol Ring // Sol Ring", and add what a card melds
 * into after its name. Those count as the first name.
 */
export async function findCardsByName(
  db: Database | Transaction,
  names: Iterable<string>,
): Promise<Map<string, Card>> {
  const wanted = [...new Set([...names].map(normalizeCardName))];
  if (wanted.length === 0) return new Map();
  // Matches how normalizeCardName treats slashes, for names such as "Summon: Choco/Mog".
  const normalized = (name: SQL) =>
    sql<string>`regexp_replace(lower(${name}), '\\s*/{1,2}\\s*', ' // ', 'g')`;
  const fullName = normalized(sql`${cards.name}`);
  const frontName = normalized(sql`split_part(${cards.name}, ' // ', 1)`);
  const rows = await db
    .select({ card: cards })
    .from(cards)
    .innerJoin(
      catalogSnapshots,
      and(
        eq(catalogSnapshots.id, cards.snapshotId),
        eq(catalogSnapshots.status, "published"),
      ),
    )
    .where(
      and(
        notInArray(cards.layout, NOT_DECK_CARDS),
        or(inArray(fullName, wanted), inArray(frontName, wanted)),
      ),
    );

  const rank = ({ legalities }: Card) =>
    LEGALITY_ORDER.indexOf(legalities.commander ?? "");
  const found = new Map<string, Card>();
  const ordered = rows.map((row) => row.card).sort((a, b) => rank(a) - rank(b));
  const keep = (key: string, card: Card) => {
    if (!found.has(key)) found.set(key, card);
  };
  // Full names first, so a card is never hidden by another card's front face.
  for (const card of ordered) keep(normalizeCardName(card.name), card);
  for (const card of ordered)
    keep(normalizeCardName(card.name.split(" // ")[0] ?? ""), card);

  const pairs = wanted.flatMap((name) => {
    const [front, back, ...rest] = name.split(" // ");
    return !found.has(name) && front && back && rest.length === 0
      ? [{ name, front, back }]
      : [];
  });
  const halves = await findCardsByName(
    db,
    pairs.flatMap(({ front, back }) => [front, back]),
  );
  for (const { name, front, back } of pairs) {
    const card = halves.get(front);
    const melds =
      card?.layout === "meld" && halves.get(back)?.layout === "meld";
    if (card && (front === back || melds)) found.set(name, card);
  }
  return found;
}

/** Published cards by Oracle ID. IDs that are not in the catalog are left out. */
export async function findCardsById(
  db: Database | Transaction,
  ids: Iterable<string>,
): Promise<Map<string, Card>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return new Map();
  const rows = await db
    .select({ card: cards })
    .from(cards)
    .innerJoin(
      catalogSnapshots,
      and(
        eq(catalogSnapshots.id, cards.snapshotId),
        eq(catalogSnapshots.status, "published"),
      ),
    )
    .where(inArray(cards.oracleId, wanted));
  return new Map(rows.map(({ card }) => [card.oracleId, card]));
}

/** When the source made the published card data. Nothing if no catalog is published. */
export async function catalogDate(db: Database): Promise<Date | undefined> {
  const [row] = await db
    .select({ date: catalogSnapshots.sourceUpdatedAt })
    .from(catalogSnapshots)
    .where(eq(catalogSnapshots.status, "published"));
  return row?.date;
}
