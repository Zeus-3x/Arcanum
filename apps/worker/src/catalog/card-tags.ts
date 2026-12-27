import { TAGS_IN_USE } from "@arcanum/core";
import { cardTags, cardTagsUpdates, type Database } from "@arcanum/db";
import { max, sql } from "drizzle-orm";
import { z } from "zod";
import { insertRows, readBulkFile } from "./bulk-file.ts";
import type { CatalogFile } from "./import.ts";

const BATCH = 5000;
/** Tags change daily, but a much smaller file is probably damaged. */
const SMALLEST_SHARE = 0.9;
/** Arbitrary key for the PostgreSQL advisory lock. */
const TAGS_LOCK = 7_301_003;

const scryfallTag = z.object({
  id: z.guid(),
  slug: z.string().min(1),
  parent_ids: z.array(z.guid()),
  taggings: z.array(z.object({ oracle_id: z.guid() })),
});
type Tag = z.infer<typeof scryfallTag>;

export async function cardTagsDate(
  db: Pick<Database, "select">,
): Promise<Date | undefined> {
  const [row] = await db
    .select({ date: max(cardTagsUpdates.sourceUpdatedAt) })
    .from(cardTagsUpdates);
  return row?.date ?? undefined;
}

/** A tag's own name and those of everything above it. */
function withParents(tag: Tag, byId: ReadonlyMap<string, Tag>): Set<string> {
  const slugs = new Set<string>();
  const waiting = [tag];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    if (slugs.has(next.slug)) continue;
    slugs.add(next.slug);
    for (const id of next.parent_ids) {
      const parent = byId.get(id);
      if (parent) waiting.push(parent);
    }
  }
  return slugs;
}

/** Replaces every card's tags at once. If anything is wrong with the file, the current tags stay. */
export async function importCardTags(
  db: Database,
  file: Pick<CatalogFile, "path" | "updatedAt">,
  { minimum = 20_000 } = {},
): Promise<{ cardCount: number }> {
  const byId = new Map<string, Tag>();
  for await (const tag of readBulkFile(file.path, (value) =>
    scryfallTag.parse(value),
  ))
    byId.set(tag.id, tag);
  const names = new Set([...byId.values()].map((tag) => tag.slug));
  const gone = TAGS_IN_USE.filter((slug) => !names.has(slug));
  if (gone.length > 0)
    throw new Error(`Scryfall no longer has these tags: ${gone.join(", ")}`);

  const byCard = new Map<string, Set<string>>();
  for (const tag of byId.values()) {
    const slugs = withParents(tag, byId);
    for (const { oracle_id } of tag.taggings) {
      const tags = byCard.get(oracle_id) ?? new Set();
      for (const slug of slugs) tags.add(slug);
      byCard.set(oracle_id, tags);
    }
  }
  if (byCard.size < minimum)
    throw new Error(
      `Only ${byCard.size} tagged cards; expected at least ${minimum}`,
    );
  const rows = [...byCard].map(([oracleId, tags]) => ({
    oracleId,
    tags: [...tags].sort(),
  }));

  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${TAGS_LOCK})`);
    const current = await cardTagsDate(tx);
    if (current && file.updatedAt < current)
      throw new Error("This file is older than the current tags");
    const before = await tx.$count(cardTags);
    if (rows.length < before * SMALLEST_SHARE)
      throw new Error(`Tagged cards fell from ${before} to ${rows.length}`);
    await tx.delete(cardTags);
    for (let start = 0; start < rows.length; start += BATCH)
      await insertRows(tx, cardTags, rows.slice(start, start + BATCH));
    await tx
      .insert(cardTagsUpdates)
      .values({ sourceUpdatedAt: file.updatedAt, cardCount: rows.length })
      .onConflictDoNothing();
  });
  return { cardCount: rows.length };
}
