import { inArray } from "drizzle-orm";
import type { Database } from "./index.ts";
import { cardTags } from "./schema.ts";

/** Tags by Oracle ID. Cards nobody has tagged are left out. */
export async function findCardTags(
  db: Database,
  oracleIds: Iterable<string>,
): Promise<Map<string, string[]>> {
  const wanted = [...new Set(oracleIds)];
  if (wanted.length === 0) return new Map();
  const rows = await db
    .select()
    .from(cardTags)
    .where(inArray(cardTags.oracleId, wanted));
  return new Map(rows.map(({ oracleId, tags }) => [oracleId, tags]));
}

/** False until tags have been downloaded for the first time. */
export async function hasCardTags(db: Database): Promise<boolean> {
  return (await db.select().from(cardTags).limit(1)).length > 0;
}
