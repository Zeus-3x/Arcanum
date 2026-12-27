import { connect, type Database } from "@arcanum/db";

let db: Database | undefined;

/** One connection pool for the whole server, opened on first use so that builds need no database. */
export function getDb(): Database {
  db ??= connect();
  return db;
}
