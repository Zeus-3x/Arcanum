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
  const parsedName = deckName.safeParse(name);
  if (!parsedName.success)
    return fail(...parsedName.error.issues.map((issue) => issue.message));
  if (list.length > 50_000)
    return fail("That list is too long to be one deck.");

  const db = getDb();
  let id: string;
  try {
    const { content, problems } = await readDeck(db, list);
    if (problems.length > 0) return fail(...problems);
    ({ id } = await createDeck(
      db,
      await currentUserId(),
      parsedName.data,
      content,
    ));
  } catch (error) {
    if (error instanceof DeckConflictError)
      return fail(...error.conflicts.map(explain));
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
