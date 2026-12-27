import {
  type BuildLimits,
  type BuildReason,
  brokenConstraints,
  type CommanderDeck,
  type Conflict,
  copiesOf,
  isThemeId,
  preflightConstraints,
  type ValidationResult,
  validateCommanderDeck,
} from "@arcanum/core";
import { and, desc, eq, max } from "drizzle-orm";
import { type Card, findCardsById } from "./find-cards.ts";
import type { Database, Transaction } from "./index.ts";
import { chosenPrintings, findPrintings, type Printing } from "./printings.ts";
import {
  catalogSnapshots,
  deckConstraints,
  deckEntries,
  decks,
  deckVersions,
  printings,
} from "./schema.ts";

/** Also thrown for decks that belong to someone else, so their existence is not revealed. */
export class DeckNotFoundError extends Error {
  constructor() {
    super("Deck not found");
  }
}

export class StaleDeckError extends Error {
  readonly currentRevision: number;
  constructor(currentRevision: number) {
    super("This deck changed since you opened it. Reload it and try again.");
    this.currentRevision = currentRevision;
  }
}

/** The change was refused and nothing was saved. */
export class DeckConflictError extends Error {
  readonly conflicts: Conflict[];
  constructor(conflicts: Conflict[]) {
    super(conflicts.map((conflict) => conflict.message).join("; "));
    this.conflicts = conflicts;
  }
}

export type Constraint = Omit<typeof deckConstraints.$inferSelect, "deckId">;

export interface Deck {
  id: string;
  name: string;
  revision: number;
  version: number;
  parentVersion: number | null;
  content: CommanderDeck;
  constraints: Constraint[];
  limits: BuildLimits;
  /** Why the deck builder added a card, by Oracle ID. Cards the player added are missing. */
  reasons: Map<string, BuildReason[]>;
  /** Checked against the current catalog each time, so it is never out of date. */
  validation: ValidationResult;
  /** Reasons the locked cards can never form a legal deck. */
  lockConflicts: Conflict[];
  /** Details for every card in the deck or its constraints that the catalog knows. */
  cards: Map<string, Card>;
  /** The versions the player picked that the catalog knows, by Oracle ID. */
  printings: Map<string, Printing>;
}

/** Which deck to change, and the revision the caller last saw. */
export interface DeckRef {
  ownerId: string;
  deckId: string;
  expectedRevision: number;
}

type DeckRow = typeof decks.$inferSelect;

async function findDeck(
  db: Database | Transaction,
  ownerId: string,
  deckId: string,
): Promise<DeckRow> {
  const [deck] = await db
    .select()
    .from(decks)
    .where(and(eq(decks.id, deckId), eq(decks.ownerId, ownerId)));
  if (!deck) throw new DeckNotFoundError();
  return deck;
}

/** Locks the deck row until the transaction ends, so changes to one deck happen one at a time. */
async function lockDeck(tx: Transaction, ref: DeckRef): Promise<DeckRow> {
  const [deck] = await tx
    .select()
    .from(decks)
    .where(and(eq(decks.id, ref.deckId), eq(decks.ownerId, ref.ownerId)))
    .for("update");
  if (!deck) throw new DeckNotFoundError();
  if (deck.revision !== ref.expectedRevision)
    throw new StaleDeckError(deck.revision);
  return deck;
}

function toContent(
  version: typeof deckVersions.$inferSelect,
  entries: (typeof deckEntries.$inferSelect)[],
): CommanderDeck {
  const inZone = (zone: string) =>
    entries.filter((entry) => entry.zone === zone);
  return {
    commanders: inZone("commander").map((entry) => entry.oracleId),
    cards: inZone("main").map(({ oracleId, quantity }) => ({
      oracleId,
      quantity,
    })),
    companion: inZone("companion")[0]?.oracleId,
    chosenColors: version.chosenColors,
    printings: version.printings,
    theme: isThemeId(version.theme) ? version.theme : undefined,
  };
}

async function readVersion(
  db: Database | Transaction,
  deckId: string,
  number: number,
) {
  const where = and(
    eq(deckVersions.deckId, deckId),
    eq(deckVersions.number, number),
  );
  const [version] = await db.select().from(deckVersions).where(where);
  if (!version) throw new RangeError(`Version ${number} does not exist`);
  const entries = await db
    .select()
    .from(deckEntries)
    .where(and(eq(deckEntries.deckId, deckId), eq(deckEntries.version, number)))
    .orderBy(deckEntries.oracleId);
  const content = toContent(version, entries);
  const reasons = new Map(
    entries.flatMap(({ oracleId, reasons }) =>
      reasons ? [[oracleId, reasons] as const] : [],
    ),
  );
  return { parent: version.parent, content, reasons };
}

const readConstraints = (
  db: Database | Transaction,
  deckId: string,
): Promise<Constraint[]> =>
  db
    .select({
      oracleId: deckConstraints.oracleId,
      kind: deckConstraints.kind,
      quantity: deckConstraints.quantity,
      printingId: deckConstraints.printingId,
    })
    .from(deckConstraints)
    .where(eq(deckConstraints.deckId, deckId))
    .orderBy(deckConstraints.oracleId);

const cardIds = (content: CommanderDeck) => [
  ...copiesOf(content).keys(),
  ...(content.companion ? [content.companion] : []),
];

/** Combines repeated cards, forgets versions of cards that are gone, and refuses quantities that make no sense. */
function normalize(content: CommanderDeck): CommanderDeck {
  if (new Set(content.commanders).size !== content.commanders.length)
    throw new RangeError("A commander is listed twice");
  const main = new Map<string, number>();
  for (const { oracleId, quantity } of content.cards) {
    if (!Number.isSafeInteger(quantity) || quantity < 1)
      throw new RangeError(`${quantity} is not a valid number of copies`);
    main.set(oracleId, (main.get(oracleId) ?? 0) + quantity);
  }
  const kept = new Set([
    ...content.commanders,
    ...main.keys(),
    ...(content.companion ? [content.companion] : []),
  ]);
  return {
    ...content,
    cards: [...main].map(([oracleId, quantity]) => ({ oracleId, quantity })),
    printings: Object.fromEntries(
      Object.entries(content.printings ?? {}).filter(([id]) => kept.has(id)),
    ),
  };
}

/** Cards already in the deck may have left the catalog since; new ones must be in it. */
async function assertKnown(
  db: Transaction,
  ids: string[],
  alreadyInDeck: string[] = [],
) {
  const existing = new Set(alreadyInDeck);
  const added = ids.filter((id) => !existing.has(id));
  const known = await findCardsById(db, added);
  const unknown = added.filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new DeckConflictError([
      {
        code: "unknown_card",
        message: "Some cards are not in the catalog",
        cards: unknown,
        resolutions: ["remove_from_deck"],
      },
    ]);
  }
}

async function assertConstraintsHold(
  tx: Transaction,
  content: CommanderDeck,
  constraints: Constraint[],
) {
  const named = await findCardsById(
    tx,
    constraints.map((constraint) => constraint.oracleId),
  );
  const conflicts = brokenConstraints(
    content,
    constraints,
    (id) => named.get(id)?.name ?? "A card no longer in the catalog",
  );
  if (conflicts.length > 0) throw new DeckConflictError(conflicts);
}

async function writeVersion(
  tx: Transaction,
  deckId: string,
  parent: number | null,
  content: CommanderDeck,
  summary: string,
  /** Reasons for the cards in it. Those for other cards are ignored. */
  reasons: ReadonlyMap<string, BuildReason[]> = new Map(),
): Promise<number> {
  const [latest] = await tx
    .select({ number: max(deckVersions.number) })
    .from(deckVersions)
    .where(eq(deckVersions.deckId, deckId));
  const number = (latest?.number ?? 0) + 1;
  await tx.insert(deckVersions).values({
    deckId,
    number,
    parent,
    summary,
    chosenColors: { ...content.chosenColors },
    printings: { ...content.printings },
    theme: content.theme,
  });
  const entries = [
    ...content.commanders.map((oracleId) => ({
      zone: "commander" as const,
      oracleId,
      quantity: 1,
    })),
    ...content.cards.map((card) => ({
      zone: "main" as const,
      ...card,
      reasons: reasons.get(card.oracleId),
    })),
    ...(content.companion
      ? [
          {
            zone: "companion" as const,
            oracleId: content.companion,
            quantity: 1,
          },
        ]
      : []),
  ];
  if (entries.length > 0)
    await tx
      .insert(deckEntries)
      .values(entries.map((entry) => ({ deckId, version: number, ...entry })));
  return number;
}

const advance = (
  tx: Transaction,
  deck: DeckRow,
  currentVersion = deck.currentVersion,
) =>
  tx
    .update(decks)
    .set({ currentVersion, revision: deck.revision + 1, updatedAt: new Date() })
    .where(eq(decks.id, deck.id));

/** Creates a deck, with constraints when restoring a backup. Refused if the contents break one. */
export async function createDeck(
  db: Database,
  ownerId: string,
  name: string,
  content: CommanderDeck = { commanders: [], cards: [] },
  constraints: Constraint[] = [],
  limits: BuildLimits = {},
): Promise<Deck> {
  const clean = normalize(content);
  const id = await db.transaction(async (tx) => {
    await assertKnown(tx, [
      ...cardIds(clean),
      ...constraints.map((constraint) => constraint.oracleId),
    ]);
    for (const { printingId, oracleId } of constraints)
      if (printingId) await assertPrintingOf(tx, printingId, oracleId);
    for (const [oracleId, id] of Object.entries(clean.printings ?? {}))
      await assertPrintingOf(tx, id, oracleId);
    await assertConstraintsHold(tx, clean, constraints);
    const [deck] = await tx
      .insert(decks)
      .values({ ownerId, name, currentVersion: 1, limits })
      .returning({ id: decks.id });
    if (!deck) throw new Error("Could not create the deck");
    await writeVersion(tx, deck.id, null, clean, "Created");
    if (constraints.length > 0)
      await tx
        .insert(deckConstraints)
        .values(
          constraints.map((constraint) => ({ deckId: deck.id, ...constraint })),
        );
    return deck.id;
  });
  return loadDeck(db, ownerId, id);
}

export async function loadDeck(
  db: Database,
  ownerId: string,
  deckId: string,
): Promise<Deck> {
  // One consistent view, even if the deck is being changed.
  return db.transaction(
    async (tx) => {
      const deck = await findDeck(tx, ownerId, deckId);
      const { parent, content, reasons } = await readVersion(
        tx,
        deckId,
        deck.currentVersion,
      );
      const constraints = await readConstraints(tx, deckId);
      const cards = await findCardsById(tx, [
        ...cardIds(content),
        ...constraints.map((constraint) => constraint.oracleId),
      ]);
      return {
        id: deck.id,
        name: deck.name,
        revision: deck.revision,
        version: deck.currentVersion,
        parentVersion: parent,
        content,
        constraints,
        limits: deck.limits,
        reasons,
        validation: validateCommanderDeck(content, cards),
        lockConflicts: preflightConstraints(content, constraints, cards),
        cards,
        printings: await chosenPrintings(tx, content.printings),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export const listDecks = (db: Database, ownerId: string) =>
  db
    .select()
    .from(decks)
    .where(eq(decks.ownerId, ownerId))
    .orderBy(desc(decks.updatedAt));

export interface DeckSummary {
  id: string;
  name: string;
  updatedAt: Date;
  /** Cards that count towards the 100. */
  size: number;
  status: ValidationResult["status"];
  colorIdentity: ValidationResult["colorIdentity"];
  /** Those the catalog knows. */
  commanders: Card[];
  /** The versions of the commanders the player picked. */
  printings: Map<string, Printing>;
}

/** Every deck with what a list of decks shows, last changed first. */
export async function deckSummaries(
  db: Database,
  ownerId: string,
): Promise<DeckSummary[]> {
  const rows = await db
    .select({ deck: decks, version: deckVersions })
    .from(decks)
    .innerJoin(
      deckVersions,
      and(
        eq(deckVersions.deckId, decks.id),
        eq(deckVersions.number, decks.currentVersion),
      ),
    )
    .where(eq(decks.ownerId, ownerId))
    .orderBy(desc(decks.updatedAt));
  const entries = await db
    .select({ entry: deckEntries })
    .from(deckEntries)
    .innerJoin(
      decks,
      and(
        eq(decks.id, deckEntries.deckId),
        eq(decks.currentVersion, deckEntries.version),
      ),
    )
    .where(eq(decks.ownerId, ownerId))
    .orderBy(deckEntries.oracleId);
  const cards = await findCardsById(
    db,
    entries.map(({ entry }) => entry.oracleId),
  );
  const leaders = new Set(
    entries.flatMap(({ entry }) =>
      entry.zone === "commander" ? [entry.oracleId] : [],
    ),
  );
  const chosen = await findPrintings(
    db,
    rows.flatMap(({ version }) =>
      Object.entries(version.printings).flatMap(([card, id]) =>
        leaders.has(card) ? [id] : [],
      ),
    ),
  );
  const byDeck = Map.groupBy(entries, ({ entry }) => entry.deckId);
  return rows.map(({ deck, version }) => {
    const content = toContent(
      version,
      (byDeck.get(deck.id) ?? []).map(({ entry }) => entry),
    );
    const { status, colorIdentity } = validateCommanderDeck(content, cards);
    return {
      id: deck.id,
      name: deck.name,
      updatedAt: deck.updatedAt,
      size: [...copiesOf(content).values()].reduce((sum, n) => sum + n, 0),
      status,
      colorIdentity,
      commanders: content.commanders.flatMap((id) => cards.get(id) ?? []),
      printings: new Map(
        content.commanders.flatMap((id) => {
          const printing = chosen.get(version.printings[id] ?? "");
          return printing ? [[id, printing] as const] : [];
        }),
      ),
    };
  });
}

export async function listVersions(
  db: Database,
  ownerId: string,
  deckId: string,
) {
  await findDeck(db, ownerId, deckId);
  return db
    .select()
    .from(deckVersions)
    .where(eq(deckVersions.deckId, deckId))
    .orderBy(desc(deckVersions.number));
}

/**
 * Saves new contents as a new version. Refused if it breaks a constraint.
 *
 * Illegal and unfinished decks can be saved; `validation` says what is wrong with them. Commanders are
 * locked by default, so replacing one needs `changeCommander`.
 */
export async function saveDeck(
  db: Database,
  ref: DeckRef,
  content: CommanderDeck,
  {
    summary,
    changeCommander = false,
    reasons,
  }: {
    summary: string;
    changeCommander?: boolean;
    /** Why new cards were added. Cards that stay keep the reasons they had. */
    reasons?: ReadonlyMap<string, BuildReason[]>;
  },
): Promise<Deck> {
  const next = normalize(content);
  await db.transaction(async (tx) => {
    const deck = await lockDeck(tx, ref);
    const { content: before, reasons: kept } = await readVersion(
      tx,
      deck.id,
      deck.currentVersion,
    );
    const dropped = before.commanders.filter(
      (id) => !next.commanders.includes(id),
    );
    if (dropped.length > 0 && !changeCommander) {
      throw new DeckConflictError([
        {
          code: "commander_locked",
          message: "This would replace the commander",
          cards: dropped,
          resolutions: ["confirm_commander_change"],
        },
      ]);
    }
    await assertKnown(tx, cardIds(next), cardIds(before));
    for (const [oracleId, id] of Object.entries(next.printings ?? {}))
      if (before.printings?.[oracleId] !== id)
        await assertPrintingOf(tx, id, oracleId);
    await assertConstraintsHold(tx, next, await readConstraints(tx, deck.id));
    await advance(
      tx,
      deck,
      await writeVersion(
        tx,
        deck.id,
        deck.currentVersion,
        next,
        summary,
        new Map([...kept, ...(reasons ?? [])]),
      ),
    );
  });
  return loadDeck(db, ref.ownerId, ref.deckId);
}

/** Makes an earlier or later version current again. Refused if it breaks a constraint set since. */
export async function restoreVersion(
  db: Database,
  ref: DeckRef,
  version: number | "parent",
): Promise<Deck> {
  await db.transaction(async (tx) => {
    const deck = await lockDeck(tx, ref);
    const target =
      version === "parent"
        ? (await readVersion(tx, deck.id, deck.currentVersion)).parent
        : version;
    if (target === null) throw new RangeError("There is nothing to undo");
    const { content } = await readVersion(tx, deck.id, target);
    await assertConstraintsHold(
      tx,
      content,
      await readConstraints(tx, deck.id),
    );
    await advance(tx, deck, target);
  });
  return loadDeck(db, ref.ownerId, ref.deckId);
}

export const undo = (db: Database, ref: DeckRef) =>
  restoreVersion(db, ref, "parent");

export interface NewConstraint {
  oracleId: string;
  kind: Constraint["kind"];
  quantity?: number;
  printingId?: string;
}

/**
 * Adds or updates constraints, all or none. Requiring a card also adds any missing copies, as a new version.
 *
 * Swapping a card between required and excluded is refused, so the player has to resolve it.
 */
export async function setConstraints(
  db: Database,
  ref: DeckRef,
  changes: NewConstraint[],
): Promise<Deck> {
  await db.transaction(async (tx) => {
    const deck = await lockDeck(tx, ref);
    await assertKnown(
      tx,
      changes.map((change) => change.oracleId),
    );
    const named = await findCardsById(
      tx,
      changes.map((change) => change.oracleId),
    );
    const current = new Map(
      (await readConstraints(tx, deck.id)).map((constraint) => [
        constraint.oracleId,
        constraint,
      ]),
    );

    for (const { oracleId, kind, quantity = 1, printingId = null } of changes) {
      if (!Number.isSafeInteger(quantity) || quantity < 1)
        throw new RangeError(`${quantity} is not a valid number of copies`);
      const existing = current.get(oracleId);
      if (
        existing &&
        existing.kind !== kind &&
        existing.kind !== "prefer" &&
        kind !== "prefer"
      ) {
        throw new DeckConflictError([
          {
            code: "required_and_excluded",
            message: `${named.get(oracleId)?.name} cannot be both required and excluded`,
            cards: [oracleId],
            resolutions: ["remove_constraint"],
          },
        ]);
      }
      if (existing && existing.kind !== "prefer" && kind === "prefer") {
        throw new DeckConflictError([
          {
            code: "would_weaken_constraint",
            message: `${named.get(oracleId)?.name} is already ${existing.kind === "require" ? "required" : "excluded"}`,
            cards: [oracleId],
            resolutions: ["remove_constraint"],
          },
        ]);
      }
      if (printingId) await assertPrintingOf(tx, printingId, oracleId);
      const row = { oracleId, kind, quantity, printingId };
      current.set(oracleId, row);
      await tx
        .insert(deckConstraints)
        .values({ deckId: deck.id, ...row })
        .onConflictDoUpdate({
          target: [deckConstraints.deckId, deckConstraints.oracleId],
          set: row,
        });
    }

    const { content } = await readVersion(tx, deck.id, deck.currentVersion);
    const copies = copiesOf(content);
    const missing = changes
      .filter((change) => change.kind === "require")
      .map(({ oracleId, quantity = 1 }) => ({
        oracleId,
        quantity: quantity - (copies.get(oracleId) ?? 0),
      }))
      .filter((card) => card.quantity > 0);
    const next = normalize({
      ...content,
      cards: [...content.cards, ...missing],
    });
    await assertConstraintsHold(tx, next, [...current.values()]);
    const names = missing
      .map((card) => named.get(card.oracleId)?.name)
      .join(", ");
    await advance(
      tx,
      deck,
      missing.length > 0
        ? await writeVersion(
            tx,
            deck.id,
            deck.currentVersion,
            next,
            `Locked ${names}`,
          )
        : undefined,
    );
  });
  return loadDeck(db, ref.ownerId, ref.deckId);
}

async function assertPrintingOf(
  tx: Transaction,
  printingId: string,
  oracleId: string,
) {
  const [printing] = await tx
    .select({ oracleId: printings.oracleId })
    .from(printings)
    .innerJoin(
      catalogSnapshots,
      and(
        eq(catalogSnapshots.id, printings.snapshotId),
        eq(catalogSnapshots.status, "published"),
      ),
    )
    .where(eq(printings.scryfallId, printingId));
  if (printing?.oracleId !== oracleId)
    throw new RangeError("That printing is of a different card");
}

/** Forgets a constraint. The card itself stays in the deck. */
export async function removeConstraint(
  db: Database,
  ref: DeckRef,
  oracleId: string,
): Promise<Deck> {
  await db.transaction(async (tx) => {
    const deck = await lockDeck(tx, ref);
    await tx
      .delete(deckConstraints)
      .where(
        and(
          eq(deckConstraints.deckId, deck.id),
          eq(deckConstraints.oracleId, oracleId),
        ),
      );
    await advance(tx, deck);
  });
  return loadDeck(db, ref.ownerId, ref.deckId);
}

export async function renameDeck(
  db: Database,
  ref: DeckRef,
  name: string,
): Promise<Deck> {
  await db.transaction(async (tx) => {
    const deck = await lockDeck(tx, ref);
    await tx.update(decks).set({ name }).where(eq(decks.id, deck.id));
    await advance(tx, deck);
  });
  return loadDeck(db, ref.ownerId, ref.deckId);
}

/** Replaces every building limit. The deck itself does not change. */
export async function setBuildLimits(
  db: Database,
  ref: DeckRef,
  limits: BuildLimits,
): Promise<Deck> {
  await db.transaction(async (tx) => {
    const deck = await lockDeck(tx, ref);
    await tx.update(decks).set({ limits }).where(eq(decks.id, deck.id));
    await advance(tx, deck);
  });
  return loadDeck(db, ref.ownerId, ref.deckId);
}

/** Deletes the deck, its history and its constraints. */
export async function deleteDeck(db: Database, ref: DeckRef): Promise<void> {
  await db.transaction(async (tx) => {
    const deck = await lockDeck(tx, ref);
    await tx.delete(decks).where(eq(decks.id, deck.id));
  });
}
