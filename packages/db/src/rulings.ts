import { asc, desc, eq } from "drizzle-orm";
import type { Database } from "./index.ts";
import { rulings } from "./schema.ts";

export type Ruling = Pick<
  typeof rulings.$inferSelect,
  "source" | "publishedAt" | "comment"
>;

/** Newest first. Rulings from one day keep the order they were published in. */
export function cardRulings(db: Database, oracleId: string): Promise<Ruling[]> {
  return db
    .select({
      source: rulings.source,
      publishedAt: rulings.publishedAt,
      comment: rulings.comment,
    })
    .from(rulings)
    .where(eq(rulings.oracleId, oracleId))
    .orderBy(desc(rulings.publishedAt), asc(rulings.position));
}
