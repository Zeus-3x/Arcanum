import { combos, combosUpdates, type Database } from "@arcanum/db";
import { max, sql } from "drizzle-orm";
import { z } from "zod";
import { insertRows, readBulkList } from "./bulk-file.ts";
import type { CatalogFile } from "./import.ts";

const BATCH = 5000;
/** Combos are added far more often than removed, so a much smaller file is probably damaged. */
const SMALLEST_SHARE = 0.9;
/** Arbitrary key for the PostgreSQL advisory lock. */
const COMBOS_LOCK = 7_301_004;
/** Enough to know a combo by. Some list 20, most of them side effects. */
const MOST_RESULTS = 4;

/** What we use of a combo, which Commander Spellbook calls a variant. Its popularity numbers are left alone. */
const variant = z.object({
  id: z.string().regex(/^[\d-]+$/),
  status: z.string(),
  spoiler: z.boolean(),
  legalities: z.object({ commander: z.boolean() }),
  uses: z.array(
    z.object({
      card: z.object({ oracleId: z.guid().nullable() }),
      quantity: z.number(),
      mustBeCommander: z.boolean(),
    }),
  ),
  requires: z.array(z.object({ template: z.object({ name: z.string() }) })),
  produces: z.array(
    z.object({
      feature: z.object({ name: z.string(), status: z.string() }),
    }),
  ),
  identity: z.string().regex(/^[WUBRGC]+$/),
  // Null while a combo is unfinished.
  manaNeeded: z.string().nullable(),
  easyPrerequisites: z.string().nullable(),
  notablePrerequisites: z.string().nullable(),
  description: z.string().nullable(),
});
type Variant = z.infer<typeof variant>;

export async function combosDate(
  db: Pick<Database, "select">,
): Promise<Date | undefined> {
  const [row] = await db
    .select({ date: max(combosUpdates.sourceUpdatedAt) })
    .from(combosUpdates);
  return row?.date ?? undefined;
}

/** Nothing for combos that are unfinished, use cards not out yet, are not for Commander or need two of a card. */
function toRow({ uses, ...combo }: Variant) {
  const cards = uses.flatMap(({ card }) => card.oracleId ?? []);
  if (
    combo.status !== "OK" ||
    combo.spoiler ||
    !combo.legalities.commander ||
    !combo.description ||
    cards.length < uses.length ||
    cards.length === 0 ||
    uses.some(({ quantity }) => quantity > 1)
  )
    return undefined;
  const results = combo.produces.map(({ feature }) => feature);
  // They mark the results that only help other combos with an H.
  const main = results.filter(({ status }) => status !== "H");
  return {
    id: combo.id,
    cards,
    commanders: uses.flatMap(({ card, mustBeCommander }) =>
      mustBeCommander && card.oracleId ? [card.oracleId] : [],
    ),
    needs: combo.requires.map(({ template }) => template.name),
    identity: combo.identity,
    results: (main.length > 0 ? main : results)
      .slice(0, MOST_RESULTS)
      .map(({ name }) => name),
    mana: combo.manaNeeded ?? "",
    prerequisites: [combo.easyPrerequisites, combo.notablePrerequisites]
      .filter(Boolean)
      .join("\n"),
    steps: combo.description,
  };
}

/** Replaces all combos at once. If anything is wrong with the file, the current ones stay. */
export async function importCombos(
  db: Database,
  file: Pick<CatalogFile, "path" | "updatedAt">,
  { minimum = 50_000 } = {},
): Promise<{ comboCount: number }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${COMBOS_LOCK})`);
    const current = await combosDate(tx);
    if (current && file.updatedAt < current)
      throw new Error("This file is older than the current combos");
    const before = await tx.$count(combos);
    await tx.delete(combos);
    let comboCount = 0;
    let rows: object[] = [];
    for await (const combo of readBulkList(file.path, "variants", (value) =>
      variant.parse(value),
    )) {
      const row = toRow(combo);
      if (!row) continue;
      comboCount++;
      rows.push(row);
      if (rows.length === BATCH) {
        await insertRows(tx, combos, rows);
        rows = [];
      }
    }
    await insertRows(tx, combos, rows);
    if (comboCount < Math.max(minimum, before * SMALLEST_SHARE))
      throw new Error(`Only ${comboCount} combos; there were ${before}`);
    await tx
      .insert(combosUpdates)
      .values({ sourceUpdatedAt: file.updatedAt, comboCount })
      .onConflictDoNothing();
    return { comboCount };
  });
}
