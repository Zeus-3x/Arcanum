import { cards, catalogSnapshots, type Database } from "@arcanum/db";
import { and, desc, eq, ne } from "drizzle-orm";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export async function publishedSnapshot(db: Database | Transaction) {
  const [row] = await db
    .select()
    .from(catalogSnapshots)
    .where(eq(catalogSnapshots.status, "published"));
  return row;
}

async function replacePublished(
  tx: Transaction,
  id: string,
  oldStatus: "retired" | "withdrawn",
) {
  await tx
    .update(catalogSnapshots)
    .set({ status: oldStatus })
    .where(eq(catalogSnapshots.status, "published"));
  await tx
    .update(catalogSnapshots)
    .set({ status: "published", publishedAt: new Date() })
    .where(eq(catalogSnapshots.id, id));
}

const latestRetired = (tx: Transaction) =>
  tx
    .select({ id: catalogSnapshots.id })
    .from(catalogSnapshots)
    .where(eq(catalogSnapshots.status, "retired"))
    .orderBy(desc(catalogSnapshots.publishedAt))
    .limit(1);

/** Readers see either the old catalog or the new one. Keeps one earlier snapshot's cards for rollback. */
export async function publish(db: Database, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    await replacePublished(tx, id, "retired");
    const [previous] = await latestRetired(tx);
    if (!previous) return;
    const old = await tx
      .update(catalogSnapshots)
      .set({ status: "removed" })
      .where(
        and(
          eq(catalogSnapshots.status, "retired"),
          ne(catalogSnapshots.id, previous.id),
        ),
      )
      .returning({ id: catalogSnapshots.id });
    for (const snapshot of old)
      await tx.delete(cards).where(eq(cards.snapshotId, snapshot.id));
  });
}

/** Returns to the previous snapshot and stops the current one from being imported again. */
export async function rollback(db: Database): Promise<string> {
  return db.transaction(async (tx) => {
    const [previous] = await latestRetired(tx);
    if (!previous) throw new Error("There is no earlier catalog to return to");
    await replacePublished(tx, previous.id, "withdrawn");
    return previous.id;
  });
}
