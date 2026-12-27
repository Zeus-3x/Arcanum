import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import type { Database, Transaction } from "@arcanum/db";
import { sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

/** Reads a compressed file with one JSON value per line. A damaged file or line throws. */
export async function* readBulkFile<T>(
  path: string,
  parse: (value: unknown) => T,
) {
  const file = createReadStream(path);
  const gunzip = createGunzip();
  const done = pipeline(file, gunzip);
  // The failure is rethrown below, once the lines have been read.
  done.catch(() => {});
  let line = 0;
  for await (const text of createInterface({
    input: gunzip,
    crlfDelay: Number.POSITIVE_INFINITY,
  })) {
    line++;
    if (!text.trim()) continue;
    try {
      yield parse(JSON.parse(text));
    } catch (error) {
      throw new Error(`Line ${line} is not usable`, { cause: error });
    }
  }
  await done;
}

const [QUOTE, BACKSLASH, OPEN, CLOSE, OPEN_LIST, CLOSE_LIST] =
  Buffer.from('"\\{}[]');

/**
 * Reads the objects in one list of a compressed JSON file, such as `{"list": [{...}, {...}]}`, one at a time.
 * For files too big to parse whole. A damaged file throws.
 */
export async function* readBulkList<T>(
  path: string,
  list: string,
  parse: (value: unknown) => T,
) {
  const file = createReadStream(path);
  const gunzip = createGunzip();
  const done = pipeline(file, gunzip);
  // The failure is rethrown below, once everything has been read.
  done.catch(() => {});
  let depth = 0;
  let inText = false;
  let escaped = false;
  let inList = false;
  let found = false;
  let count = 0;
  /** The object or the outermost text being read. */
  let parts: Buffer[] = [];
  let lastText = "";
  for await (const chunk of gunzip as AsyncIterable<Buffer>) {
    // Where the current part starts in this chunk, or -1 if none is being read.
    let start = parts.length > 0 ? 0 : -1;
    const finish = (end: number) => {
      parts.push(chunk.subarray(start, end));
      const text = Buffer.concat(parts).toString();
      parts = [];
      start = -1;
      return text;
    };
    for (let at = 0; at < chunk.length; at++) {
      const byte = chunk[at];
      if (inText) {
        if (escaped) escaped = false;
        else if (byte === BACKSLASH) escaped = true;
        else if (byte === QUOTE) {
          inText = false;
          if (depth === 1) lastText = finish(at + 1);
        }
      } else if (byte === QUOTE) {
        inText = true;
        if (depth === 1) start = at;
      } else if (byte === OPEN || byte === OPEN_LIST) {
        if (depth === 1) {
          inList = byte === OPEN_LIST && lastText === JSON.stringify(list);
          found ||= inList;
        }
        if (depth === 2 && inList) start = at;
        depth++;
      } else if (byte === CLOSE || byte === CLOSE_LIST) {
        depth--;
        if (depth === 2 && inList) {
          count++;
          try {
            yield parse(JSON.parse(finish(at + 1)));
          } catch (error) {
            throw new Error(`Item ${count} is not usable`, { cause: error });
          }
        }
      }
    }
    if (start >= 0) parts.push(chunk.subarray(start));
  }
  await done;
  if (!found || depth !== 0 || inText)
    throw new Error(`The file has no complete list "${list}"`);
}

/** Sends rows as one JSON value, which is much faster than a parameter per column. Rows need every column. */
export async function insertRows(
  db: Database | Transaction,
  table: PgTable,
  rows: object[],
) {
  if (rows.length === 0) return;
  const snakeCase = (key: string) =>
    key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
  const json = JSON.stringify(
    rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [snakeCase(key), value]),
      ),
    ),
  );
  await db.execute(
    sql`insert into ${table} select * from jsonb_populate_recordset(null::${table}, ${json}::jsonb)`,
  );
}
