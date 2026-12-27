import type { Candidate, Color } from "@arcanum/core";
import { and, eq, notInArray, sql } from "drizzle-orm";
import { NOT_DECK_CARDS } from "./find-cards.ts";
import type { Database } from "./index.ts";
import { cards, cardTags, catalogSnapshots, printings } from "./schema.ts";

/** Every released, legal card that fits a color identity, with what the deck builder needs to compare them. */
export async function findCandidates(
  db: Database,
  identity: readonly Color[],
): Promise<Candidate[]> {
  // Online-only cards cannot be put in a paper deck.
  const printed = db
    .select({
      snapshotId: printings.snapshotId,
      oracleId: printings.oracleId,
      sets: sql<number>`count(distinct ${printings.setCode})`
        .mapWith(Number)
        .as("sets"),
      commanderSets:
        sql<number>`count(distinct ${printings.setCode}) filter (where ${printings.setName} ilike '%commander%')`
          .mapWith(Number)
          .as("commander_sets"),
    })
    .from(printings)
    .where(
      sql`'paper' = any(${printings.games}) and ${printings.releasedAt} <= current_date`,
    )
    .groupBy(printings.snapshotId, printings.oracleId)
    .as("printed");
  const rows = await db
    .select({
      card: cards,
      tags: cardTags.tags,
      sets: printed.sets,
      commanderSets: printed.commanderSets,
    })
    .from(cards)
    .innerJoin(
      catalogSnapshots,
      and(
        eq(catalogSnapshots.id, cards.snapshotId),
        eq(catalogSnapshots.status, "published"),
      ),
    )
    .innerJoin(
      printed,
      and(
        eq(printed.snapshotId, cards.snapshotId),
        eq(printed.oracleId, cards.oracleId),
      ),
    )
    .leftJoin(cardTags, eq(cardTags.oracleId, cards.oracleId))
    .where(
      and(
        notInArray(cards.layout, NOT_DECK_CARDS),
        sql`${cards.legalities}->>'commander' = 'legal'`,
        sql`${cards.colorIdentity} <@ ${sql.param([...identity])}::text[]`,
      ),
    );
  return rows.map((row) => ({ ...row, tags: row.tags ?? [] }));
}
