import { and, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "./index.ts";
import type { Printing } from "./printings.ts";
import { catalogSnapshots, printings } from "./schema.ts";

/** The cheapest known price of one version in US dollars, in any finish. */
export function usdOf({ prices }: Pick<Printing, "prices">): number | null {
  const known = [prices.usd, prices.usd_foil, prices.usd_etched].flatMap(
    (price) => (price ? [Number(price)] : []),
  );
  return known.length > 0 ? Math.min(...known) : null;
}

/** The cheapest known price of each card in US dollars, in any finish. Cards without a price are left out. */
export async function cheapestUsd(
  db: Database,
  oracleIds: Iterable<string>,
  /** Versions the player picked, by Oracle ID. These cards cost what that version does. */
  chosen: Iterable<Printing> = [],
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
  const found = new Map(
    rows.flatMap(({ oracleId, usd }) =>
      usd === null ? [] : [[oracleId, Number(usd)] as const],
    ),
  );
  for (const printing of chosen) {
    const usd = usdOf(printing);
    if (usd === null) found.delete(printing.oracleId);
    else if (wanted.includes(printing.oracleId))
      found.set(printing.oracleId, usd);
  }
  return found;
}
