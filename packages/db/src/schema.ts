import type { BuildLimits, BuildReason } from "@arcanum/core";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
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
    /** The first release of any printing. Later than today for cards that are not out yet. */
    releasedAt: date(),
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
    /** Addresses by size, and the "artist". One entry per printed side. */
    images: jsonb().$type<Record<string, string>[]>().notNull(),
    /** Decimal strings by currency and finish, dated by the snapshot's sourceUpdatedAt. Null means unknown, not free. */
    prices: jsonb().$type<Record<string, string | null>>().notNull(),
    /** TCGplayer's number for this version. Null if they do not sell it. */
    tcgplayerId: integer(),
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

/** Published explanations of how a card works. All are replaced together, apart from card snapshots. */
export const rulings = pgTable(
  "rulings",
  {
    oracleId: uuid().notNull(),
    /** The order they were given in, for each card. */
    position: integer().notNull(),
    /** "wotc" for official rulings, or "scryfall" for Scryfall's own notes. */
    source: text().notNull(),
    publishedAt: date().notNull(),
    comment: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.oracleId, table.position] })],
);

/** A record of each rulings file we loaded. The newest is the one in use. */
export const rulingsUpdates = pgTable("rulings_updates", {
  sourceUpdatedAt: timestamp({ withTimezone: true }).primaryKey(),
  rulingCount: integer().notNull(),
  importedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Scryfall's community tags for each card, such as "mana-rock". All are replaced together. */
export const cardTags = pgTable("card_tags", {
  oracleId: uuid().primaryKey(),
  /** Includes the parents of each tag. */
  tags: text().array().notNull(),
});

/** A record of each tag file we loaded. The newest is the one in use. */
export const cardTagsUpdates = pgTable("card_tags_updates", {
  sourceUpdatedAt: timestamp({ withTimezone: true }).primaryKey(),
  cardCount: integer().notNull(),
  importedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/**
 * Combos from Commander Spellbook (https://commanderspellbook.com), used with credit and a link. All are
 * replaced together.
 */
export const combos = pgTable(
  "combos",
  {
    /** Their number for it, as in the address of its page. */
    id: text().primaryKey(),
    /** Oracle IDs. */
    cards: uuid().array().notNull(),
    /** Those of the cards that must be a commander. */
    commanders: uuid().array().notNull(),
    /** Anything else it takes that many cards can be, such as "Haste Enabler". */
    needs: text().array().notNull(),
    /** Colors as letters, such as "BG", or "C" for none. */
    identity: text().notNull(),
    /** What it does, the most useful first. */
    results: text().array().notNull(),
    mana: text().notNull(),
    prerequisites: text().notNull(),
    /** One step per line. */
    steps: text().notNull(),
  },
  (table) => [
    index("combos_by_card").using("gin", table.cards),
    index("two_card_combos")
      .on(table.id)
      .where(
        sql`cardinality(${table.cards}) = 2 and cardinality(${table.needs}) = 0`,
      ),
  ],
);

/** A record of each combo file we loaded. The newest is the one in use. */
export const combosUpdates = pgTable("combos_updates", {
  sourceUpdatedAt: timestamp({ withTimezone: true }).primaryKey(),
  comboCount: integer().notNull(),
  importedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Accounts elsewhere that a user signs in with. Only the ID is kept: no name, email address or picture. */
export const identities = pgTable(
  "identities",
  {
    provider: text().notNull(),
    /** The provider's own ID for the account, which never changes. */
    subject: text().notNull(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.provider, table.subject] }),
    // One account of each kind, so it is always clear which one to use.
    uniqueIndex().on(table.userId, table.provider),
  ],
);

/** Browsers that are signed in. */
export const sessions = pgTable(
  "sessions",
  {
    /** A hash of the secret in the browser's cookie, so a copy of this table signs nobody in. */
    id: text().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [index().on(table.userId), index().on(table.expiresAt)],
);

export const decks = pgTable(
  "decks",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ownerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text().notNull(),
    format: text().notNull().default("commander"),
    /** The version being shown. Undo points it at an earlier one. */
    currentVersion: integer().notNull(),
    /** What automatic building must respect. Like constraints, these outlast any version. */
    limits: jsonb().$type<BuildLimits>().notNull().default({}),
    /** Rises with every change to the deck or its constraints, so stale edits can be refused. */
    revision: integer().notNull().default(1),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index().on(table.ownerId, table.updatedAt)],
);

/** A saved state of a deck. Rows are added, never changed. */
export const deckVersions = pgTable(
  "deck_versions",
  {
    deckId: uuid()
      .notNull()
      .references(() => decks.id, { onDelete: "cascade" }),
    number: integer().notNull(),
    /** The version this one was made from. Null for the first. */
    parent: integer(),
    summary: text().notNull(),
    chosenColors: jsonb()
      .$type<Record<string, "W" | "U" | "B" | "R" | "G">>()
      .notNull()
      .default({}),
    /** Scryfall IDs of the versions the player picked, by Oracle ID. */
    printings: jsonb().$type<Record<string, string>>().notNull().default({}),
    /** Null when the player has not picked one. */
    theme: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.deckId, table.number] })],
);

export const deckZone = pgEnum("deck_zone", ["commander", "main", "companion"]);

/**
 * Oracle IDs are not foreign keys: cards belong to catalog snapshots, which come and go, and a deck
 * must outlive them.
 */
export const deckEntries = pgTable(
  "deck_entries",
  {
    deckId: uuid().notNull(),
    version: integer().notNull(),
    zone: deckZone().notNull(),
    oracleId: uuid().notNull(),
    quantity: integer().notNull(),
    /** Why the deck builder added it. Null for cards the player added. */
    reasons: jsonb().$type<BuildReason[]>(),
  },
  (table) => [
    primaryKey({
      columns: [table.deckId, table.version, table.zone, table.oracleId],
    }),
    foreignKey({
      columns: [table.deckId, table.version],
      foreignColumns: [deckVersions.deckId, deckVersions.number],
    }).onDelete("cascade"),
    check("deck_entry_quantity", sql`${table.quantity} > 0`),
  ],
);

export const constraintKind = pgEnum("constraint_kind", [
  "require",
  "exclude",
  "prefer",
]);

/** One row per card, so a card cannot be both required and excluded. */
export const deckConstraints = pgTable(
  "deck_constraints",
  {
    deckId: uuid()
      .notNull()
      .references(() => decks.id, { onDelete: "cascade" }),
    oracleId: uuid().notNull(),
    kind: constraintKind().notNull(),
    quantity: integer().notNull().default(1),
    /** The exact printing the player wants, by Scryfall ID. */
    printingId: uuid(),
  },
  (table) => [
    primaryKey({ columns: [table.deckId, table.oracleId] }),
    check("constraint_quantity", sql`${table.quantity} > 0`),
  ],
);

/** A record of each collection import. */
export const collectionImports = pgTable(
  "collection_imports",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ownerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fileName: text().notNull(),
    sha256: text().notNull(),
    /** Whether it replaced the collection or added to it. */
    replaced: boolean().notNull(),
    copies: integer().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index().on(table.ownerId, table.createdAt)],
);

export const finish = pgEnum("finish", ["normal", "foil", "etched"]);

/** Cards a player owns. Card and printing IDs are not foreign keys, for the same reason as in decks. */
export const collectionItems = pgTable(
  "collection_items",
  {
    id: uuid().primaryKey().default(sql`uuidv7()`),
    ownerId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    importId: uuid()
      .notNull()
      .references(() => collectionImports.id, { onDelete: "cascade" }),
    oracleId: uuid().notNull(),
    /** The Scryfall ID of the exact printing. Null when the file did not say clearly. */
    printingId: uuid(),
    quantity: integer().notNull(),
    finish: finish().notNull(),
    condition: text(),
    language: text(),
    binder: text(),
    /** For one copy. Null means unknown, not free. */
    purchasePrice: numeric(),
    purchaseCurrency: text(),
    misprint: boolean().notNull(),
    altered: boolean().notNull(),
    signed: boolean().notNull(),
    /** Kept, but not counted as owned. */
    proxy: boolean().notNull(),
  },
  (table) => [
    index().on(table.ownerId, table.oracleId),
    index().on(table.importId),
    check("collection_item_quantity", sql`${table.quantity} > 0`),
  ],
);
