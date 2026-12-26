import { sql } from "drizzle-orm";
import {
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const snapshotStatus = pgEnum("snapshot_status", [
  "staging",
  "published",
  "retired",
  "failed",
]);

/** One imported version of the card catalog. At most one is published. */
export const catalogSnapshots = pgTable(
  "catalog_snapshots",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    source: text().notNull(),
    sourceUpdatedAt: timestamp({ withTimezone: true }).notNull(),
    sha256: text().notNull(),
    status: snapshotStatus().notNull().default("staging"),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    uniqueIndex("one_published_snapshot")
      .on(table.status)
      .where(sql`${table.status} = 'published'`),
  ],
);
