import {
  buildDeck,
  type CommanderDeck,
  THEME_IDS,
  THEMES,
  withCommanders,
  withCompanion,
  withCopies,
} from "@arcanum/core";
import {
  cheapestUsd,
  type Database,
  type Deck,
  DeckConflictError,
  DeckNotFoundError,
  type DeckRef,
  findCandidates,
  findCardsById,
  findCardTags,
  hasCardTags,
  loadDeck,
  ownedCounts,
  ownsAnything,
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
  bracket: z.int().min(1).max(5).optional(),
});

const deckEdit = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("change"),
    oracleId,
    by: z.int().min(-999).max(999),
  }),
  z.strictObject({ type: z.literal("remove"), oracleId }),
  z.strictObject({
    type: z.literal("commanders"),
    oracleIds: z.array(oracleId).max(2),
    /** Commanders are locked, so dropping one needs this. */
    replace: z.boolean(),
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
  const { ownerId, deckId } = ref;
  if (!(await hasCardTags(db)))
    throw new RangeError(
      "Building needs card tags, which have not been downloaded yet.",
    );
  const deck = await loadDeck(db, ownerId, deckId);
  const candidates = await findCandidates(db, deck.validation.colorIdentity);
  const ids = [
    ...new Set([
      ...deck.cards.keys(),
      ...candidates.map(({ card }) => card.oracleId),
    ]),
  ];
  const [usd, hasCollection, owned, tagsOf] = await Promise.all([
    cheapestUsd(db, ids),
    ownsAnything(db, ownerId),
    ownedCounts(db, ownerId, ids),
    findCardTags(db, deck.cards.keys()),
  ]);
  const result = buildDeck({
    deck: deck.content,
    constraints: deck.constraints,
    limits: deck.limits,
    cards: deck.cards,
    tagsOf,
    candidates,
    supply: { usd, owned: hasCollection ? owned : null },
  });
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
  // Saving checks the revision, so it does not matter if the deck changes after this is read.
  const save = async (
    change: (content: CommanderDeck) => CommanderDeck,
    summary: string,
    changeCommander = false,
  ) => {
    const { content } = await loadDeck(db, ref.ownerId, ref.deckId);
    return saveDeck(db, ref, change(content), { summary, changeCommander });
  };
  switch (edit.type) {
    case "change": {
      const count = Math.abs(edit.by) === 1 ? "" : `${Math.abs(edit.by)} `;
      return save(
        (content) => withCopies(content, edit.oracleId, (n) => n + edit.by),
        `${edit.by < 0 ? "Removed" : "Added"} ${count}${await nameOf(edit.oracleId)}`,
      );
    }
    case "remove":
      return save(
        (content) => withCopies(content, edit.oracleId, () => 0),
        `Removed ${await nameOf(edit.oracleId)}`,
      );
    case "commanders":
      return save(
        (content) => withCommanders(content, edit.oracleIds),
        edit.oracleIds.length > 0
          ? `Commander: ${await nameOf(...edit.oracleIds)}`
          : "Removed the commander",
        edit.replace,
      );
    case "companion":
      return save(
        (content) => withCompanion(content, edit.oracleId ?? undefined),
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
