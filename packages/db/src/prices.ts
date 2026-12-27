import { and, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "./index.ts";
import { catalogSnapshots, printings } from "./schema.ts";

/** The cheapest known price of each card in US dollars, in any finish. Cards without a price are left out. */
export async function cheapestUsd(
  db: Database,
  oracleIds: Iterable<string>,
): Promise<Map<string, number>> {
  const wanted = [...new Set(oracleIds)];
  if (wanted.length === 0) return new Map();
  const price = (key: string) =>
    sql`(${printings.prices}->>${sql.raw(`'${key}'`)})::numeric`;
  const rows = await db
    .select({
      oracleId: printings.oracleId,
      usd: sql<
        string | null
      >`min(least(${price("usd")}, ${price("usd_foil")}, ${price("usd_etched")}))`,
    })
    .from(printings)
    .innerJoin(
      catalogSnapshots,
      and(
        eq(catalogSnapshots.id, printings.snapshotId),
        eq(catalogSnapshots.status, "published"),
      ),
    )
    .where(inArray(printings.oracleId, wanted))
    .groupBy(printings.oracleId);
  return new Map(
    rows.flatMap(({ oracleId, usd }) =>
      usd === null ? [] : [[oracleId, Number(usd)] as const],
    ),
  );
}
