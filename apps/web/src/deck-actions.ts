"use server";

import {
  createDeck,
  DeckConflictError,
  deleteDeck,
  readDeck,
  StaleDeckError,
} from "@arcanum/db";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "./db.ts";
import {
  type DeckEdit,
  deckName,
  type EditResult,
  editDeck,
} from "./edit-deck.ts";
import { explain } from "./explain.ts";
import { type Backup, looksLikeBackup, readBackup } from "./export-deck.ts";
import { currentUserId } from "./user.ts";

// Next.js refuses these requests when they come from another website.

export async function sendEdit(
  deckId: string,
  revision: number,
  edit: DeckEdit,
): Promise<EditResult> {
  return editDeck(getDb(), await currentUserId(), { deckId, revision, edit });
}

export interface NewDeckState {
  name: string;
  list: string;
  errors: string[];
}

export async function createDeckFromForm(
  _previous: NewDeckState,
  form: FormData,
): Promise<NewDeckState> {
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
  const parsedName = deckName.safeParse(name.trim() || backup?.name || "");
  if (!parsedName.success)
    return fail(...parsedName.error.issues.map((issue) => issue.message));

  const db = getDb();
  let id: string;
  try {
    const { content, problems } = backup
      ? { content: backup.content, problems: [] }
      : await readDeck(db, text);
    if (problems.length > 0) return fail(...problems);
    ({ id } = await createDeck(
      db,
      await currentUserId(),
      parsedName.data,
      content,
      backup?.constraints,
      backup?.limits,
    ));
  } catch (error) {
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
