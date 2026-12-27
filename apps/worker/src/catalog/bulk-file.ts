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
