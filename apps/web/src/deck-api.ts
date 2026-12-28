import { type Database, DeckNotFoundError } from "@arcanum/db";
import { z } from "zod";
import { getDb } from "./db.ts";
import { BusyError, limited, type Work } from "./limits.ts";
import { findUserId } from "./user.ts";

/** Answers a request of someone who is signed in, unless they ask for far too much. */
export async function forUser(
  work: Work,
  answer: (db: Database, userId: string) => Promise<Response>,
): Promise<Response> {
  const userId = await findUserId();
  if (!userId)
    return Response.json({ error: "Sign in first" }, { status: 401 });
  try {
    return await limited(userId, [work], () => answer(getDb(), userId));
  } catch (error) {
    if (!(error instanceof BusyError)) throw error;
    return Response.json(
      { error: error.message },
      { status: 429, headers: { "retry-after": "30" } },
    );
  }
}

/** Answers a request about one of the user's own decks with JSON. */
export const deckJson = (
  params: Promise<{ id: string }>,
  find: (db: Database, ownerId: string, deckId: string) => Promise<unknown>,
): Promise<Response> =>
  forUser("heavy", async (db, ownerId) => {
    const id = z.uuid().safeParse((await params).id);
    try {
      if (!id.success) throw new DeckNotFoundError();
      return Response.json(await find(db, ownerId, id.data), {
        headers: { "cache-control": "private, no-store" },
      });
    } catch (error) {
      if (error instanceof DeckNotFoundError)
        return Response.json({ error: "Deck not found" }, { status: 404 });
      throw error;
    }
  });
