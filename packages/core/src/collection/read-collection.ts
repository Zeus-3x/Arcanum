import { parseDecklist } from "../decklist.ts";
import { CsvError, type CsvRow, parseCsv, unescapeCell } from "./csv.ts";

export type Finish = "normal" | "foil" | "etched";

/** One line of a collection file, not yet matched to the catalog. */
export interface CollectionRow {
  line: number;
  /** The original cells, for reporting problems. */
  cells: string[];
  quantity: number;
  name?: string | undefined;
  scryfallId?: string | undefined;
  /** A set code, or a full set name in some files. */
  set?: string | undefined;
  collectorNumber?: string | undefined;
  finish: Finish;
  condition?: string | undefined;
  language?: string | undefined;
  binder?: string | undefined;
  /** Missing means unknown, not free. */
  purchasePrice?: string | undefined;
  purchaseCurrency?: string | undefined;
  misprint: boolean;
  altered: boolean;
  signed: boolean;
  proxy: boolean;
}

export interface RowProblem {
  line: number;
  cells: string[];
  reason: string;
}

export interface CollectionFile {
  kind: "csv" | "text";
  header: string[];
  rows: CollectionRow[];
  problems: RowProblem[];
  /** Rows from lists and decks instead of binders. They may be wishes, or repeat cards from binders. */
  notInBinders: CollectionRow[];
  /** How the columns were read. Null for a plain list. */
  columns: CollectionColumns | null;
  /** Nothing was read, because no column says which card a row is. The player has to choose. */
  needsColumns: boolean;
  /** The first two rows as written, to help choose columns. */
  firstRows: string[][];
}

export interface CollectionColumns {
  /** Whether the first row holds column names instead of a card. */
  hasHeader: boolean;
  /** The position of each column, from 0. */
  at: Partial<Record<CollectionColumn, number>>;
}

/** Column names by meaning, ignoring case and punctuation. The first match wins. */
const COLUMNS = {
  name: ["name", "cardname", "card"],
  quantity: ["quantity", "qty", "count", "amount"],
  scryfallId: ["scryfallid"],
  set: ["setcode", "editioncode", "set", "edition", "setname"],
  collectorNumber: ["collectornumber", "cardnumber", "number"],
  finish: ["foil", "finish"],
  condition: ["condition"],
  language: ["language", "lang"],
  binder: ["bindername", "binder", "location", "folder"],
  binderType: ["bindertype"],
  purchasePrice: ["purchaseprice"],
  purchaseCurrency: ["purchasepricecurrency"],
  misprint: ["misprint"],
  altered: ["altered", "alter"],
  signed: ["signed"],
  proxy: ["proxy"],
} as const;
export type CollectionColumn = keyof typeof COLUMNS;
type Column = CollectionColumn;
export const COLLECTION_COLUMNS = Object.keys(COLUMNS) as [Column, ...Column[]];

const FINISHES: Record<string, Finish> = {
  "": "normal",
  normal: "normal",
  nonfoil: "normal",
  false: "normal",
  no: "normal",
  foil: "foil",
  true: "foil",
  yes: "foil",
  etched: "etched",
  "foil etched": "etched",
};
const YES = new Set(["true", "yes", "1"]);
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Reads a ManaBox export, a similar CSV, or a plain list such as "2 Sol Ring (CMM) 396". Columns are
 * found by name unless the player chose them.
 */
export function readCollection(
  text: string,
  chosen?: CollectionColumns,
): CollectionFile {
  if (chosen) return readCsv(parseCsv(text), chosen);
  const firstLine = text.trimStart().split(/[\r\n]/, 1)[0] ?? "";
  const [header] = parseCsv(
    firstLine.split('"').length % 2 === 1 ? firstLine : "",
  );
  const at = findColumns(header?.cells ?? []);
  if (identifiesCards(at))
    return readCsv(parseCsv(text), { hasHeader: true, at });
  const list = readText(text);
  const table = list.problems.length > list.rows.length && readTable(text);
  return table
    ? readCsv(table, {
        hasHeader: true,
        at: findColumns(table[0]?.cells ?? []),
      })
    : list;
}

const identifiesCards = (at: CollectionColumns["at"]) =>
  at.name !== undefined ||
  at.scryfallId !== undefined ||
  (at.set !== undefined && at.collectorNumber !== undefined);

/** The rows of a CSV whose columns we do not know, or nothing if this does not look like one. */
function readTable(text: string): CsvRow[] | undefined {
  try {
    const rows = parseCsv(text);
    const [first, second] = rows.map((row) => row.cells.length);
    return first && first > 1 && first === second ? rows : undefined;
  } catch (error) {
    if (error instanceof CsvError) return undefined;
    throw error;
  }
}

function findColumns(header: string[]): Partial<Record<Column, number>> {
  const keys = header.map((cell) =>
    cell.toLowerCase().replace(/[^a-z0-9]/g, ""),
  );
  const found: Partial<Record<Column, number>> = {};
  for (const [column, names] of Object.entries(COLUMNS) as [
    Column,
    readonly string[],
  ][]) {
    const at = names
      .map((name) => keys.indexOf(name))
      .find((index) => index >= 0);
    if (at !== undefined) found[column] = at;
  }
  return found;
}

function readCsv(table: CsvRow[], columns: CollectionColumns): CollectionFile {
  const { hasHeader, at: positions } = columns;
  const first = table[0]?.cells ?? [];
  const file: CollectionFile = {
    kind: "csv",
    header: hasHeader ? first : first.map((_, index) => `Column ${index + 1}`),
    rows: [],
    problems: [],
    notInBinders: [],
    columns,
    needsColumns: !identifiesCards(positions),
    firstRows: table.slice(0, 2).map((row) => row.cells),
  };
  if (file.needsColumns) return file;
  for (const row of hasHeader ? table.slice(1) : table) {
    const get = (column: Column) => {
      const at = positions[column];
      return at === undefined ? "" : unescapeCell((row.cells[at] ?? "").trim());
    };
    const result = readRow(
      row,
      get,
      positions.quantity !== undefined,
      file.header.length,
    );
    if (typeof result === "string")
      file.problems.push({ ...row, reason: result });
    else if (["", "binder"].includes(get("binderType").toLowerCase()))
      file.rows.push(result);
    else file.notInBinders.push(result);
  }
  return file;
}

function readRow(
  { line, cells }: CsvRow,
  get: (column: Column) => string,
  hasQuantity: boolean,
  width: number,
): CollectionRow | string {
  if (cells.length > width)
    return "This row has more cells than the header. A name with a comma may need quotes";
  const quantity = hasQuantity ? get("quantity") : "1";
  if (!isQuantity(quantity)) return `"${quantity}" is not a valid quantity`;
  const finish = FINISHES[get("finish").toLowerCase()];
  if (!finish)
    return `"${get("finish")}" is not a finish we know. Use normal, foil or etched`;
  const scryfallId = get("scryfallId").toLowerCase();
  if (scryfallId && !UUID.test(scryfallId))
    return `"${scryfallId}" is not a Scryfall ID`;
  const price = get("purchasePrice");
  if (price && !/^\d{1,9}(\.\d{1,6})?$/.test(price))
    return `"${price}" is not a valid price`;
  const text = (column: Column) => get(column) || undefined;
  const flag = (column: Column) => YES.has(get(column).toLowerCase());
  return {
    line,
    cells,
    quantity: Number(quantity),
    name: text("name"),
    scryfallId: scryfallId || undefined,
    set: text("set"),
    collectorNumber: text("collectorNumber"),
    finish,
    condition: text("condition")
      ?.toLowerCase()
      .replace(/[\s-]+/g, "_"),
    language: text("language")?.toLowerCase(),
    binder: text("binder"),
    purchasePrice: price || undefined,
    purchaseCurrency: price
      ? text("purchaseCurrency")?.toUpperCase()
      : undefined,
    misprint: flag("misprint"),
    altered: flag("altered"),
    signed: flag("signed"),
    proxy: flag("proxy"),
  };
}

function readText(text: string): CollectionFile {
  const { entries, unreadable } = parseDecklist(text);
  const lines = text.split(/\r\n|\r|\n/);
  const file: CollectionFile = {
    kind: "text",
    header: ["Line"],
    rows: [],
    problems: unreadable.map(({ line, text: content }) => ({
      line,
      cells: [content],
      reason: "Cannot read this line",
    })),
    notInBinders: [],
    columns: null,
    needsColumns: false,
    firstRows: [],
  };
  for (const {
    line,
    quantity,
    name,
    setCode,
    collectorNumber,
    finish,
  } of entries) {
    const cells = [lines[line - 1]?.trim() ?? ""];
    if (!isQuantity(String(quantity)))
      file.problems.push({
        line,
        cells,
        reason: `${quantity} is not a valid quantity`,
      });
    else
      file.rows.push({
        line,
        cells,
        quantity,
        name,
        set: setCode,
        collectorNumber,
        finish: finish ?? "normal",
        misprint: false,
        altered: false,
        signed: false,
        proxy: false,
      });
  }
  return file;
}

const isQuantity = (value: string) =>
  /^\d{1,5}$/.test(value) && Number(value) > 0;
