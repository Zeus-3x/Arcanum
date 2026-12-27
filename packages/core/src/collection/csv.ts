export class CsvError extends Error {}

export interface CsvRow {
  /** Where the row starts in the file. */
  line: number;
  cells: string[];
}

/** Reads CSV text (RFC 4180). The separator is a comma, semicolon or tab, whichever the first line uses most. */
export function parseCsv(input: string): CsvRow[] {
  const text = input.replace(/^\uFEFF/, "");
  const firstLine = (/^[^\r\n]*/.exec(text)?.[0] ?? "").replace(/"[^"]*"/g, "");
  const count = (separator: string) => firstLine.split(separator).length;
  const separator = [",", ";", "\t"].reduce((best, next) =>
    count(next) > count(best) ? next : best,
  );

  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let cell = "";
  let line = 1;
  let start = 1;
  let quoted = false;
  const endRow = () => {
    cells.push(cell);
    if (cells.some((value) => value.trim())) rows.push({ line: start, cells });
    cells = [];
    cell = "";
  };
  for (let at = 0; at < text.length; at++) {
    const char = text[at] as string;
    const newline = char === "\n" || (char === "\r" && text[at + 1] !== "\n");
    if (newline) line++;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[at + 1] === '"') {
        cell += '"';
        at++;
      } else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) {
      cells.push(cell);
      cell = "";
    } else if (newline) {
      endRow();
      start = line;
    } else if (char !== "\r") cell += char;
  }
  if (quoted)
    throw new CsvError(
      `The quote that opens in the row at line ${start} is never closed`,
    );
  endRow();
  return rows;
}

/**
 * Writes CSV that is safe to open in a spreadsheet. Cells that could run as a formula get a leading
 * apostrophe, which `unescapeCell` removes.
 */
export function writeCsv(rows: readonly (readonly string[])[]): string {
  const toCell = (value: string) => {
    const safe = /^'*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",;\t\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return rows.map((row) => `${row.map(toCell).join(",")}\r\n`).join("");
}

/** Undoes the apostrophe `writeCsv` adds, so names such as "+2 Mace" survive. */
export const unescapeCell = (value: string) =>
  value.replace(/^'(?='*[=+\-@\t\r])/, "");
