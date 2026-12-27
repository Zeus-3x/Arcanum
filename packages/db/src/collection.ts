import { createHash } from "node:crypto";
import {
  type CollectionColumns,
  type CollectionFile,
  type CollectionRow,
  normalizeCardName,
  type RowProblem,
  readCollection,
} from "@arcanum/core";
import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  inArray,
  sql,
  sum,
} from "drizzle-orm";
import { type Card, findCardsById, findCardsByName } from "./find-cards.ts";
import type { Database, Transaction } from "./index.ts";
import {
  cards,
  catalogSnapshots,
  collectionImports,
  collectionItems,
  printings,
  users,
} from "./schema.ts";

type NewItem = Omit<
  typeof collectionItems.$inferInsert,
  "ownerId" | "importId"
>;

export interface CollectionPreview
  extends Pick<CollectionFile, "columns" | "needsColumns" | "firstRows"> {
  header: string[];
  /** Copies that will be imported. */
  copies: number;
  differentCards: number;
  /** Rows that will not be imported, and why. */
  problems: RowProblem[];
  /** Rows that will be imported, with something the player should know. */
  notes: RowProblem[];
  /** Rows left out because they come from lists or decks, not binders. */
  skippedRows: number;
  proxies: number;
  /** This exact file is already part of the collection. */
  alreadyImported: boolean;
}

export interface CollectionInput {
  fileName: string;
  text: string;
  /** Also import rows that are in lists and decks. */
  includeLists: boolean;
  /** The columns the player chose. Without them, we find them by name. */
  columns?: CollectionColumns | undefined;
}

/** The preview no longer matches, because the card data changed in between. Nothing was saved. */
export class PreviewChangedError extends Error {
  constructor() {
    super("The card data changed since the preview. Check the file again.");
  }
}

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

/** Reads and matches a file without saving anything. */
export async function previewCollection(
  db: Database,
  ownerId: string,
  input: CollectionInput,
): Promise<CollectionPreview> {
  return (await prepare(db, ownerId, input)).preview;
}

/** Saves the rows that match, all or none. `expectedCopies` comes from the preview the player saw. */
export async function importCollection(
  db: Database,
  ownerId: string,
  input: CollectionInput & { replace: boolean; expectedCopies: number },
): Promise<void> {
  await db.transaction(async (tx) => {
    // One import at a time per player.
    await tx.select().from(users).where(eq(users.id, ownerId)).for("update");
    const { preview, items } = await prepare(tx, ownerId, input);
    if (preview.copies !== input.expectedCopies)
      throw new PreviewChangedError();
    if (items.length === 0)
      throw new RangeError("There are no cards to import");
    if (input.replace)
      await tx
        .delete(collectionItems)
        .where(eq(collectionItems.ownerId, ownerId));
    const [saved] = await tx
      .insert(collectionImports)
      .values({
        ownerId,
        fileName: input.fileName,
        sha256: sha256(input.text),
        replaced: input.replace,
        copies: preview.copies,
      })
      .returning({ id: collectionImports.id });
    if (!saved) throw new Error("Could not record the import");
    for (let start = 0; start < items.length; start += 2000)
      await tx
        .insert(collectionItems)
        .values(
          items
            .slice(start, start + 2000)
            .map((item) => ({ ...item, ownerId, importId: saved.id })),
        );
  });
}

async function prepare(
  db: Database | Transaction,
  ownerId: string,
  input: CollectionInput,
): Promise<{ preview: CollectionPreview; items: NewItem[] }> {
  const file = readCollection(input.text, input.columns);
  const rows = input.includeLists
    ? [...file.rows, ...file.notInBinders]
    : file.rows;
  const { matched, problems, notes } = await matchRows(db, rows);
  const items = matched.map(({ row, oracleId, printingId }): NewItem => {
    const {
      line: _line,
      cells: _cells,
      name: _name,
      scryfallId: _id,
      set: _set,
      collectorNumber: _number,
      ...details
    } = row;
    return { ...details, oracleId, printingId };
  });
  const [existing] = await db
    .select({ id: collectionItems.id })
    .from(collectionItems)
    .innerJoin(
      collectionImports,
      eq(collectionImports.id, collectionItems.importId),
    )
    .where(
      and(
        eq(collectionItems.ownerId, ownerId),
        eq(collectionImports.sha256, sha256(input.text)),
      ),
    )
    .limit(1);
  const byLine = (a: RowProblem, b: RowProblem) => a.line - b.line;
  const total = (list: NewItem[]) =>
    list.reduce((copies, item) => copies + item.quantity, 0);
  return {
    items,
    preview: {
      header: file.header,
      columns: file.columns,
      needsColumns: file.needsColumns,
      firstRows: file.firstRows,
      copies: total(items),
      differentCards: new Set(items.map((item) => item.oracleId)).size,
      problems: [...file.problems, ...problems].sort(byLine),
      notes: notes.sort(byLine),
      skippedRows: input.includeLists ? 0 : file.notInBinders.length,
      proxies: total(items.filter((item) => item.proxy)),
      alreadyImported: existing !== undefined,
    },
  };
}

interface Match {
  row: CollectionRow;
  oracleId: string;
  printingId: string | null;
}
type PrintingRow = {
  scryfallId: string;
  oracleId: string;
  setCode: string;
  setName: string;
  collectorNumber: string;
};

/** Matches by exact printing ID, then set and number, then name. An unclear printing is left empty, never guessed. */
async function matchRows(db: Database | Transaction, rows: CollectionRow[]) {
  const matched: Match[] = [];
  const problems: RowProblem[] = [];
  const notes: RowProblem[] = [];
  const fields = {
    scryfallId: printings.scryfallId,
    oracleId: printings.oracleId,
    setCode: printings.setCode,
    setName: printings.setName,
    collectorNumber: printings.collectorNumber,
  };
  const published = and(
    eq(catalogSnapshots.id, printings.snapshotId),
    eq(catalogSnapshots.status, "published"),
  );
  const find = (where: ReturnType<typeof sql>): Promise<PrintingRow[]> =>
    db
      .select(fields)
      .from(printings)
      .innerJoin(catalogSnapshots, published)
      .where(where);
  const list = (values: Iterable<string | undefined>) =>
    sql.param([...new Set([...values].filter((value) => value !== undefined))]);

  const byId = new Map(
    (
      await find(
        sql`${printings.scryfallId} = any(${list(rows.map((row) => row.scryfallId))}::uuid[])`,
      )
    ).map((printing) => [printing.scryfallId, printing]),
  );
  const rest = rows.filter(
    (row) => !row.scryfallId || !byId.has(row.scryfallId),
  );
  const named = await findCardsByName(
    db,
    rest.flatMap((row) => row.name ?? []),
  );
  const cardOf = (row: CollectionRow): Card | undefined =>
    row.name ? named.get(normalizeCardName(row.name)) : undefined;
  const inSets =
    rest.length === 0
      ? []
      : await find(sql`(
    lower(${printings.setCode}) = any(${list(rest.map((row) => row.set?.toLowerCase()))}::text[])
    or lower(${printings.setName}) = any(${list(rest.map((row) => row.set?.toLowerCase()))}::text[])
  ) and (
    lower(${printings.collectorNumber}) = any(${list(rest.map((row) => row.collectorNumber?.toLowerCase()))}::text[])
    or ${printings.oracleId} = any(${list(rest.map((row) => cardOf(row)?.oracleId))}::uuid[])
  )`);
  const bySet = new Map<string, PrintingRow[]>();
  for (const printing of inSets)
    for (const key of new Set([
      printing.setCode.toLowerCase(),
      printing.setName.toLowerCase(),
    ]))
      bySet.set(key, [...(bySet.get(key) ?? []), printing]);

  const names = await findCardsById(
    db,
    [...byId.values(), ...inSets].map((printing) => printing.oracleId),
  );
  const nameOf = (oracleId: string) => names.get(oracleId)?.name ?? "";
  const sameName = (given: string, oracleId: string) => {
    const [full, front] = [
      nameOf(oracleId),
      nameOf(oracleId).split(" // ")[0] ?? "",
    ].map(normalizeCardName);
    return [full, front].includes(normalizeCardName(given));
  };

  for (const row of rows) {
    const accept = (
      oracleId: string,
      printingId: string | null,
      note?: string,
    ) => {
      matched.push({ row, oracleId, printingId });
      if (note) notes.push({ line: row.line, cells: row.cells, reason: note });
    };
    const reject = (reason: string) =>
      problems.push({ line: row.line, cells: row.cells, reason });

    const exact = row.scryfallId ? byId.get(row.scryfallId) : undefined;
    if (exact) {
      const differs =
        row.name !== undefined && !sameName(row.name, exact.oracleId);
      accept(
        exact.oracleId,
        exact.scryfallId,
        differs
          ? `The Scryfall ID is for ${nameOf(exact.oracleId)}, so that is what we used`
          : undefined,
      );
      continue;
    }

    const set = row.set?.toLowerCase();
    const inSet = (set && bySet.get(set)) || [];
    const numbered = inSet.filter(
      (printing) =>
        printing.collectorNumber.toLowerCase() ===
        row.collectorNumber?.toLowerCase(),
    );
    const [sameNumber] = numbered;
    const oneCard =
      sameNumber &&
      numbered.every((printing) => printing.oracleId === sameNumber.oracleId);
    if (
      sameNumber &&
      oneCard &&
      (!row.name || sameName(row.name, sameNumber.oracleId))
    ) {
      // The same number can exist in several languages. Then the card is certain but the printing is not.
      accept(
        sameNumber.oracleId,
        numbered.length === 1 ? sameNumber.scryfallId : null,
      );
      continue;
    }
    if (!row.name) {
      reject(
        row.set && row.collectorNumber
          ? `There is no single card numbered ${row.collectorNumber} in ${row.set}`
          : "There is no card we can look up by this row",
      );
      continue;
    }
    if (sameNumber && row.collectorNumber) {
      reject(
        `${row.set} ${row.collectorNumber} is ${nameOf(sameNumber.oracleId)}, not ${row.name}`,
      );
      continue;
    }
    const card = cardOf(row);
    if (!card) {
      reject(`There is no card named "${row.name}"`);
      continue;
    }
    const candidates = inSet.filter(
      (printing) => printing.oracleId === card.oracleId,
    );
    const [only] = candidates;
    if (only && candidates.length === 1 && !row.collectorNumber)
      accept(card.oracleId, only.scryfallId);
    else if (!row.set && !row.scryfallId) accept(card.oracleId, null);
    else
      accept(
        card.oracleId,
        null,
        candidates.length > 1 && !row.collectorNumber
          ? `${row.set} has several printings of this card, so we did not pick one`
          : "We know the card but not this printing",
      );
  }
  return { matched, problems, notes };
}

/** How many real copies the player has of each card. Cards they do not own are left out. */
export async function ownedCounts(
  db: Database,
  ownerId: string,
  oracleIds: string[],
): Promise<Map<string, number>> {
  if (oracleIds.length === 0) return new Map();
  const rows = await db
    .select({
      oracleId: collectionItems.oracleId,
      copies: sum(collectionItems.quantity).mapWith(Number),
    })
    .from(collectionItems)
    .where(
      and(
        eq(collectionItems.ownerId, ownerId),
        eq(collectionItems.proxy, false),
        inArray(collectionItems.oracleId, oracleIds),
      ),
    )
    .groupBy(collectionItems.oracleId);
  return new Map(rows.map((row) => [row.oracleId, row.copies]));
}

export async function ownsAnything(
  db: Database,
  ownerId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: collectionItems.id })
    .from(collectionItems)
    .where(eq(collectionItems.ownerId, ownerId))
    .limit(1);
  return rows.length > 0;
}

export async function collectionSummary(db: Database, ownerId: string) {
  const mine = eq(collectionItems.ownerId, ownerId);
  const [[totals], [known], imports] = await Promise.all([
    db
      .select({
        copies:
          sql<number>`coalesce(sum(${collectionItems.quantity}) filter (where not ${collectionItems.proxy}), 0)`.mapWith(
            Number,
          ),
        proxies:
          sql<number>`coalesce(sum(${collectionItems.quantity}) filter (where ${collectionItems.proxy}), 0)`.mapWith(
            Number,
          ),
        differentCards: countDistinct(collectionItems.oracleId),
      })
      .from(collectionItems)
      .where(mine),
    db
      .select({ cards: count() })
      .from(cards)
      .innerJoin(
        catalogSnapshots,
        and(
          eq(catalogSnapshots.id, cards.snapshotId),
          eq(catalogSnapshots.status, "published"),
        ),
      )
      .where(
        inArray(
          cards.oracleId,
          db
            .select({ id: collectionItems.oracleId })
            .from(collectionItems)
            .where(mine),
        ),
      ),
    db
      .select()
      .from(collectionImports)
      .where(eq(collectionImports.ownerId, ownerId))
      .orderBy(desc(collectionImports.createdAt))
      .limit(20),
  ]);
  const { copies = 0, proxies = 0, differentCards = 0 } = totals ?? {};
  return {
    copies,
    proxies,
    differentCards,
    missingFromCatalog: differentCards - (known?.cards ?? 0),
    imports,
  };
}

/** Deletes every owned card and the record of past imports. */
export async function clearCollection(
  db: Database,
  ownerId: string,
): Promise<void> {
  await db
    .delete(collectionImports)
    .where(eq(collectionImports.ownerId, ownerId));
}
