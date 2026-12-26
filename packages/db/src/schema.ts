import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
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
  /** Rolled back by a person. Never imported again automatically. */
  "withdrawn",
  /** Superseded, with its cards deleted. Kept as a record. */
  "removed",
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
    cardCount: integer(),
    printingCount: integer(),
    commanderLegalCount: integer(),
    error: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    uniqueIndex("one_published_snapshot")
      .on(table.status)
      .where(sql`${table.status} = 'published'`),
  ],
);

export interface CardFace {
  name: string;
  manaCost: string;
  typeLine: string;
  oracleText: string;
  power?: string | undefined;
  toughness?: string | undefined;
  loyalty?: string | undefined;
  defense?: string | undefined;
}

/** A card as the rules see it, whatever its printing. Includes tokens and cards no format allows. */
export const cards = pgTable(
  "cards",
  {
    snapshotId: uuid()
      .notNull()
      .references(() => catalogSnapshots.id, { onDelete: "cascade" }),
    oracleId: uuid().notNull(),
    name: text().notNull(),
    layout: text().notNull(),
    manaValue: numeric({ mode: "number" }).notNull(),
    typeLine: text().notNull(),
    colors: text().array().notNull(),
    colorIdentity: text().array().notNull(),
    keywords: text().array().notNull(),
    faces: jsonb().$type<CardFace[]>().notNull(),
    legalities: jsonb().$type<Record<string, string>>().notNull(),
    gameChanger: boolean().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.snapshotId, table.oracleId] }),
    index().on(table.snapshotId, table.name),
  ],
);

export const printings = pgTable(
  "printings",
  {
    snapshotId: uuid().notNull(),
    scryfallId: uuid().notNull(),
    oracleId: uuid().notNull(),
    setCode: text().notNull(),
    setName: text().notNull(),
    collectorNumber: text().notNull(),
    language: text().notNull(),
    rarity: text().notNull(),
    releasedAt: date().notNull(),
    finishes: text().array().notNull(),
    games: text().array().notNull(),
    /** One entry per printed side. */
    images: jsonb().$type<Record<string, string>[]>().notNull(),
    /** Decimal strings by currency and finish, dated by the snapshot's sourceUpdatedAt. Null means unknown, not free. */
    prices: jsonb().$type<Record<string, string | null>>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.snapshotId, table.scryfallId] }),
    foreignKey({
      columns: [table.snapshotId, table.oracleId],
      foreignColumns: [cards.snapshotId, cards.oracleId],
    }).onDelete("cascade"),
    index().on(table.snapshotId, table.oracleId),
    uniqueIndex().on(
      table.snapshotId,
      table.setCode,
      table.collectorNumber,
      table.language,
    ),
  ],
);
