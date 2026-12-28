"use server";

import { THEME_IDS } from "@arcanum/core";
import {
  createDeck,
  DeckConflictError,
  deleteDeck,
  findCardsById,
  readDeck,
  StaleDeckError,
} from "@arcanum/db";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "./db.ts";
import {
  type DeckEdit,
  deckName,
  type EditResult,
  editDeck,
} from "./edit-deck.ts";
import { explain } from "./explain.ts";
import { type Backup, looksLikeBackup, readBackup } from "./export-deck.ts";
import { BusyError, limited } from "./limits.ts";
import { MOST_FAVORITES } from "./most-favorites.ts";
import { currentUserId, findUserId } from "./user.ts";

// Next.js refuses these requests when they come from another website.

const HEAVY_EDITS = new Set<unknown>(["build"] satisfies DeckEdit["type"][]);

export async function sendEdit(
  deckId: string,
  revision: number,
  edit: DeckEdit,
): Promise<EditResult> {
  const ownerId = await findUserId();
  if (!ownerId)
    return {
      ok: false,
      messages: [
        "You are signed out, so this change was not saved. Reload the page to sign in again.",
      ],
    };
  try {
    return await limited(
      ownerId,
      HEAVY_EDITS.has(edit?.type) ? ["change", "heavy"] : ["change"],
      () => editDeck(getDb(), ownerId, { deckId, revision, edit }),
    );
  } catch (error) {
    if (error instanceof BusyError)
      return { ok: false, messages: [error.message] };
    throw error;
  }
}

const NEW_DECK = "New deck";
/** Names a deck after its commander until the player picks a name. */
async function nameAfter(commanders: readonly string[]): Promise<string> {
  const cards = await findCardsById(getDb(), commanders);
  const names = commanders.flatMap(
    (id) => cards.get(id)?.name.split(" // ")[0] ?? [],
  );
  return names.join(" and ").slice(0, 100) || NEW_DECK;
}

export interface NewDeckState {
  name: string;
  list: string;
  errors: string[];
  /** The deck was made, but these lines should be looked at first. */
  made?: { id: string; notes: string[] };
}

export async function createDeckFromForm(
  _previous: NewDeckState,
  form: FormData,
): Promise<NewDeckState> {
  const ownerId = await currentUserId("/new?from=list");
  const name = String(form.get("name") ?? "");
  const list = String(form.get("list") ?? "");
  const fail = (...errors: string[]): NewDeckState => ({ name, list, errors });
  const file = form.get("file");
  const text = file instanceof File && file.size > 0 ? await file.text() : list;
  if (text.length > 500_000) return fail("That is too long to be one deck.");
  if (text.includes("\0"))
    return fail("That does not look like a decklist or a backup.");

  let backup: Backup | undefined;
  if (looksLikeBackup(text)) {
    const read = readBackup(text);
    if ("error" in read) return fail(read.error);
    backup = read;
  }
  const db = getDb();
  const typedName = name.trim() || backup?.name;
  const parsedName = deckName.safeParse(typedName ?? NEW_DECK);
  if (!parsedName.success)
    return fail(...parsedName.error.issues.map((issue) => issue.message));

  let id: string;
  let lookAt: string[];
  try {
    const { content, problems, notes } = backup
      ? { content: backup.content, problems: [], notes: [] }
      : await readDeck(db, text);
    lookAt = notes;
    if (problems.length > 0) return fail(...problems);
    const newName = typedName
      ? parsedName.data
      : await nameAfter(content.commanders);
    ({ id } = await limited(ownerId, ["change"], () =>
      createDeck(
        db,
        ownerId,
        newName,
        content,
        backup?.constraints,
        backup?.limits,
      ),
    ));
  } catch (error) {
    if (error instanceof BusyError) return fail(error.message);
    if (error instanceof DeckConflictError)
      return fail(
        ...error.conflicts.flatMap((conflict) =>
          conflict.code === "unknown_card"
            ? conflict.cards.map(
                (card) =>
                  `${backup?.names.get(card) ?? card} is not in the card catalog.`,
              )
            : [explain(conflict)],
        ),
      );
    if (error instanceof RangeError) return fail(error.message);
    throw error;
  }
  if (lookAt.length > 0)
    return { name, list, errors: [], made: { id, notes: lookAt } };
  redirect(`/decks/${id}`);
}

const newDeck = z.strictObject({
  commander: z.uuid(),
  /** Leads the deck too. */
  partner: z.uuid().optional(),
  /** The version to use, by Scryfall ID. */
  printingId: z.uuid().optional(),
  /** Cards to start with. They are locked, as the player asked for them. */
  cards: z.array(z.uuid()).max(MOST_FAVORITES),
  theme: z.enum(THEME_IDS).optional(),
});

/** Starts a deck with its commander. Returns a message if that failed. */
export async function startDeck(
  request: z.infer<typeof newDeck>,
): Promise<string> {
  const { commander, partner, printingId, theme, ...wanted } =
    newDeck.parse(request);
  const commanders = partner ? [commander, partner] : [commander];
  const cards = [...new Set(wanted.cards)]
    .filter((oracleId) => !commanders.includes(oracleId))
    .map((oracleId) => ({ oracleId, quantity: 1 }));
  const ownerId = await currentUserId("/new");
  let id: string;
  try {
    const name = await nameAfter(commanders);
    ({ id } = await limited(ownerId, ["change"], () =>
      createDeck(
        getDb(),
        ownerId,
        name,
        {
          commanders,
          cards,
          theme,
          printings: printingId ? { [commander]: printingId } : {},
        },
        cards.map((card) => ({ ...card, kind: "require", printingId: null })),
      ),
    ));
  } catch (error) {
    if (error instanceof BusyError) return error.message;
    if (!(error instanceof DeckConflictError)) throw error;
    return error.conflicts.map(explain).join(" ");
  }
  redirect(`/decks/${id}`);
}

/** Returns a message if the deck was not deleted. */
export async function removeDeck(
  deckId: string,
  expectedRevision: number,
): Promise<string> {
  try {
    await deleteDeck(getDb(), {
      ownerId: await currentUserId(),
      deckId,
      expectedRevision,
    });
  } catch (error) {
    if (!(error instanceof StaleDeckError)) throw error;
    return "This deck was changed somewhere else. Reload the page before deleting it.";
  }
  refresh();
  redirect("/");
}
