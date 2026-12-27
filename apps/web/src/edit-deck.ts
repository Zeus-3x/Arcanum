import {
  type BuildReason,
  buildDeck,
  type CommanderDeck,
  THEME_IDS,
  THEMES,
  withCommanders,
  withCompanion,
  withCopies,
} from "@arcanum/core";
import {
  type Database,
  type Deck,
  DeckConflictError,
  DeckNotFoundError,
  type DeckRef,
  findCardsById,
  findPrintings,
  loadDeck,
  removeConstraint,
  renameDeck,
  restoreVersion,
  StaleDeckError,
  saveDeck,
  setBuildLimits,
  setConstraints,
  undo,
} from "@arcanum/db";
import { z } from "zod";
import { buildInput } from "./build-input.ts";
import { type DeckView, deckView } from "./deck-view.ts";
import { explain } from "./explain.ts";

const oracleId = z.uuid();
const copies = z.int().min(1).max(999);

export const deckName = z
  .string()
  .trim()
  .min(1, "Give the deck a name")
  .max(100, "Use 100 characters or fewer");

/** Limits for building a deck. Also read from backups. */
export const buildLimits = z.strictObject({
  budgetUsd: z
    .number()
    .min(0, "The budget cannot be negative")
    .max(1_000_000, "That budget is too large")
    .optional(),
  ownedOnly: z.boolean().optional(),
  noCombos: z.boolean().optional(),
  bracket: z.int().min(1).max(5).optional(),
});

/** Scryfall IDs of versions to use for the cards being added, by Oracle ID. */
const printings = z.record(oracleId, z.uuid()).optional();

const label = z.string().max(100);
const count = z.int().min(0).max(999);
/** Why a card was suggested, sent back by the browser when the player takes it. */
const reasons = z
  .array(
    z.discriminatedUnion("kind", [
      z.strictObject({
        kind: z.literal("need"),
        goal: label,
        had: count,
        aim: count,
      }),
      z.strictObject({
        kind: z.literal("commander"),
        tags: z.array(label).max(100),
      }),
      z.strictObject({ kind: z.literal("printed"), sets: count }),
      z.strictObject({
        kind: z.enum(["locked", "preferred", "owned"]),
      }),
      z.strictObject({
        kind: z.literal("land"),
        colors: z.array(z.enum(["W", "U", "B", "R", "G"])).max(5),
      }),
      z.strictObject({
        kind: z.literal("combo"),
        with: z.array(z.string().max(200)).max(5),
        result: z.string().max(300),
      }),
      z.strictObject({ kind: z.literal("basic_land") }),
      z.strictObject({ kind: z.literal("best_left") }),
    ]) satisfies z.ZodType<BuildReason>,
  )
  .max(20);

const deckEdit = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("change"),
    oracleId,
    by: z.int().min(-999).max(999),
    printings,
    reasons: reasons.optional(),
  }),
  z.strictObject({
    type: z.literal("version"),
    oracleId,
    /** Null goes back to the usual one. */
    printingId: z.uuid().nullable(),
  }),
  z.strictObject({ type: z.literal("remove"), oracleId }),
  z.strictObject({ type: z.literal("swap"), oracleId, for: oracleId }),
  /** Several swaps in one step. */
  z.strictObject({
    type: z.literal("package"),
    cuts: z
      .array(z.strictObject({ oracleId, quantity: copies }))
      .min(1)
      .max(20),
    adds: z
      .array(z.strictObject({ oracleId, quantity: copies, reasons }))
      .min(1)
      .max(20),
  }),
  z.strictObject({
    type: z.literal("commanders"),
    oracleIds: z.array(oracleId).max(2),
    /** Commanders are locked, so dropping one needs this. */
    replace: z.boolean(),
    printings,
  }),
  z.strictObject({
    type: z.literal("chooseColor"),
    oracleId,
    color: z.enum(["W", "U", "B", "R", "G"]),
  }),
  z.strictObject({ type: z.literal("lock"), oracleId, quantity: copies }),
  z.strictObject({ type: z.literal("exclude"), oracleId }),
  z.strictObject({ type: z.literal("unlock"), oracleId }),
  z.strictObject({
    type: z.literal("companion"),
    oracleId: oracleId.nullable(),
    printings,
  }),
  z.strictObject({
    type: z.literal("theme"),
    theme: z.enum(THEME_IDS).nullable(),
  }),
  z.strictObject({ type: z.literal("limits"), limits: buildLimits }),
  z.strictObject({ type: z.literal("build") }),
  z.strictObject({ type: z.literal("undo") }),
  z.strictObject({ type: z.literal("restore"), version: z.int().min(1) }),
  z.strictObject({ type: z.literal("rename"), name: deckName }),
]);
export type DeckEdit = z.infer<typeof deckEdit>;

const request = z.strictObject({
  deckId: z.uuid(),
  revision: z.int(),
  edit: deckEdit,
});

/** On failure nothing was saved. `deck` is then the latest version, when the browser's copy was out of date. */
export type EditResult =
  | { ok: true; deck: DeckView; notes: string[] }
  | { ok: false; messages: string[]; deck?: DeckView };

/** Applies one edit from the browser. The input is untrusted. */
export async function editDeck(
  db: Database,
  ownerId: string,
  input: unknown,
): Promise<EditResult> {
  const parsed = request.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      messages: parsed.error.issues.map((issue) => issue.message),
    };
  const { deckId, revision, edit } = parsed.data;
  try {
    const ref = { ownerId, deckId, expectedRevision: revision };
    const { deck, notes } =
      edit.type === "build"
        ? await build(db, ref)
        : { deck: await apply(db, ref, edit), notes: [] };
    return { ok: true, deck: await deckView(db, ownerId, deck), notes };
  } catch (error) {
    if (error instanceof DeckConflictError)
      return { ok: false, messages: error.conflicts.map(explain) };
    if (error instanceof DeckNotFoundError)
      return { ok: false, messages: ["This deck no longer exists."] };
    if (error instanceof RangeError)
      return { ok: false, messages: [error.message] };
    if (error instanceof StaleDeckError) {
      const latest = await deckView(
        db,
        ownerId,
        await loadDeck(db, ownerId, deckId),
      );
      return {
        ok: false,
        messages: [
          "This deck was changed somewhere else, so your last change was not saved. This is the latest version.",
        ],
        deck: latest,
      };
    }
    throw error;
  }
}

/** Fills the empty slots. What is already in the deck stays. */
async function build(db: Database, ref: DeckRef) {
  const deck = await loadDeck(db, ref.ownerId, ref.deckId);
  const result = buildDeck(await buildInput(db, ref.ownerId, deck));
  if (!result.ok) throw new DeckConflictError(result.conflicts);
  const { added, notes, reasons } = result;
  const saved = await saveDeck(db, ref, result.deck, {
    summary: `Built the deck: added ${added} ${added === 1 ? "card" : "cards"}`,
    reasons,
  });
  return { deck: saved, notes };
}

async function apply(
  db: Database,
  ref: DeckRef,
  edit: Exclude<DeckEdit, { type: "build" }>,
): Promise<Deck> {
  const nameOf = async (...ids: string[]) => {
    const found = await findCardsById(db, ids);
    return ids
      .map((id) => found.get(id)?.name ?? "a card no longer in the catalog")
      .join(" and ");
  };
  const listOf = async (list: { oracleId: string }[]) =>
    (await Promise.all(list.map(({ oracleId }) => nameOf(oracleId)))).join(
      ", ",
    );
  // Saving checks the revision, so it does not matter if the deck changes after this is read.
  const save = async (
    change: (content: CommanderDeck) => CommanderDeck,
    summary: string,
    {
      changeCommander = false,
      why,
    }: { changeCommander?: boolean; why?: Map<string, BuildReason[]> } = {},
  ) => {
    const { content } = await loadDeck(db, ref.ownerId, ref.deckId);
    return saveDeck(db, ref, change(content), {
      summary,
      changeCommander,
      ...(why && { reasons: why }),
    });
  };
  const picking =
    (change: (content: CommanderDeck) => CommanderDeck, picked = {}) =>
    (content: CommanderDeck) => {
      const next = change(content);
      return { ...next, printings: { ...next.printings, ...picked } };
    };
  switch (edit.type) {
    case "change": {
      const count = Math.abs(edit.by) === 1 ? "" : `${Math.abs(edit.by)} `;
      return save(
        picking(
          (content) => withCopies(content, edit.oracleId, (n) => n + edit.by),
          edit.printings,
        ),
        `${edit.by < 0 ? "Removed" : "Added"} ${count}${await nameOf(edit.oracleId)}`,
        edit.reasons && { why: new Map([[edit.oracleId, edit.reasons]]) },
      );
    }
    case "version": {
      const { printingId } = edit;
      const name = await nameOf(edit.oracleId);
      const printing =
        printingId && (await findPrintings(db, [printingId])).get(printingId);
      return save(
        (content) => {
          const { [edit.oracleId]: _, ...others } = content.printings ?? {};
          return {
            ...content,
            printings: printingId
              ? { ...others, [edit.oracleId]: printingId }
              : others,
          };
        },
        printing
          ? `${name}: ${printing.setName} version`
          : `${name}: usual version`,
      );
    }
    case "remove":
      return save(
        (content) => withCopies(content, edit.oracleId, () => 0),
        `Removed ${await nameOf(edit.oracleId)}`,
      );
    case "swap":
      return save(
        (content) => {
          if (!content.cards.some((card) => card.oracleId === edit.oracleId))
            throw new RangeError("The card to replace is not in the deck.");
          return withCopies(
            withCopies(content, edit.oracleId, (n) => n - 1),
            edit.for,
            (n) => n + 1,
          );
        },
        `Swapped ${await nameOf(edit.oracleId)} for ${await nameOf(edit.for)}`,
      );
    case "package": {
      const { cuts, adds } = edit;
      const total = cuts.reduce((sum, { quantity }) => sum + quantity, 0);
      return save(
        (content) => {
          let next = content;
          for (const { oracleId, quantity } of cuts) {
            const have = next.cards.find((c) => c.oracleId === oracleId);
            if ((have?.quantity ?? 0) < quantity)
              throw new RangeError("A card to replace is not in the deck.");
            next = withCopies(next, oracleId, (n) => n - quantity);
          }
          for (const { oracleId, quantity } of adds)
            next = withCopies(next, oracleId, (n) => n + quantity);
          return next;
        },
        `Swapped ${total} cards: ${await listOf(cuts)} for ${await listOf(adds)}`,
        { why: new Map(adds.map((add) => [add.oracleId, add.reasons])) },
      );
    }
    case "commanders":
      return save(
        picking(
          (content) => withCommanders(content, edit.oracleIds),
          edit.printings,
        ),
        edit.oracleIds.length > 0
          ? `Commander: ${await nameOf(...edit.oracleIds)}`
          : "Removed the commander",
        { changeCommander: edit.replace },
      );
    case "companion":
      return save(
        picking(
          (content) => withCompanion(content, edit.oracleId ?? undefined),
          edit.printings,
        ),
        edit.oracleId
          ? `Companion: ${await nameOf(edit.oracleId)}`
          : "Removed the companion",
      );
    case "chooseColor":
      return save(
        (content) => ({
          ...content,
          chosenColors: {
            ...content.chosenColors,
            [edit.oracleId]: edit.color,
          },
        }),
        `Chose ${edit.color} for ${await nameOf(edit.oracleId)}`,
      );
    case "theme":
      return save(
        (content) => ({ ...content, theme: edit.theme ?? undefined }),
        edit.theme ? `Theme: ${THEMES[edit.theme].name}` : "Removed the theme",
      );
    case "lock":
      return setConstraints(db, ref, [
        { oracleId: edit.oracleId, kind: "require", quantity: edit.quantity },
      ]);
    case "exclude":
      return setConstraints(db, ref, [
        { oracleId: edit.oracleId, kind: "exclude" },
      ]);
    case "unlock":
      return removeConstraint(db, ref, edit.oracleId);
    case "limits":
      return setBuildLimits(db, ref, edit.limits);
    case "undo":
      return undo(db, ref);
    case "restore":
      return restoreVersion(db, ref, edit.version);
    case "rename":
      return renameDeck(db, ref, edit.name);
  }
}
