import type { Color, ComboCards, WinningCombo } from "@arcanum/core";
import { inArray, type SQL, sql } from "drizzle-orm";
import type { Database } from "./index.ts";
import { combos } from "./schema.ts";

export type Combo = typeof combos.$inferSelect;

const uuids = (ids: Iterable<string>): SQL =>
  sql`${sql.param([...new Set(ids)])}::uuid[]`;
const isTwoCards = sql`cardinality(${combos.cards}) = 2 and cardinality(${combos.needs}) = 0`;

const inColors = (identity: readonly Color[]) =>
  sql`translate(${combos.identity}, ${`C${identity.join("")}`}, '') = ''`;

/** Pairs of Oracle IDs that are a combo by themselves. With `within`, only pairs of those cards. */
export async function twoCardCombos(
  db: Database,
  within?: Iterable<string>,
): Promise<[string, string][]> {
  const rows = await db
    .select({ cards: combos.cards, commanders: combos.commanders })
    .from(combos)
    .where(
      within
        ? sql`${isTwoCards} and ${combos.cards} <@ ${uuids(within)}`
        : isTwoCards,
    )
    .orderBy(combos.id);
  return rows.flatMap(({ cards: [a, b] }) => (a && b ? [[a, b]] : []));
}

/** Combos to build a deck around: two cards, or three if one is a commander. */
export async function combosToPlan(
  db: Database,
  commanders: readonly string[],
  identity: readonly Color[],
): Promise<WinningCombo[]> {
  const leaders = uuids(commanders);
  return db
    .select({
      id: combos.id,
      cards: combos.cards,
      results: combos.results,
      mana: combos.mana,
      prerequisites: combos.prerequisites,
    })
    .from(combos)
    .where(
      sql`((${isTwoCards}) or (cardinality(${combos.cards}) = 3 and cardinality(${combos.needs}) = 0 and ${combos.cards} && ${leaders}))
        and ${combos.commanders} <@ ${leaders}
        and ${inColors(identity)}`,
    )
    .orderBy(combos.id);
}

/** Combos that the cards make, or would make with one more card of these colors. */
export async function combosNear(
  db: Database,
  oracleIds: Iterable<string>,
  commanders: readonly string[],
  identity: readonly Color[],
): Promise<ComboCards[]> {
  const have = uuids(oracleIds);
  return db
    .select({ id: combos.id, cards: combos.cards, needs: combos.needs })
    .from(combos)
    .where(
      sql`${combos.cards} && ${have}
        and ${combos.commanders} <@ ${uuids(commanders)}
        and ${inColors(identity)}
        and (select count(*) from unnest(${combos.cards}) card where card <> all(${have})) <= 1`,
    )
    .orderBy(combos.id);
}

export async function findCombos(
  db: Database,
  ids: readonly string[],
): Promise<Map<string, Combo>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select()
    .from(combos)
    .where(inArray(combos.id, [...ids]));
  return new Map(rows.map((combo) => [combo.id, combo]));
}

/** False until combos have been downloaded for the first time. */
export async function hasCombos(db: Database): Promise<boolean> {
  return (await db.select({ id: combos.id }).from(combos).limit(1)).length > 0;
}
