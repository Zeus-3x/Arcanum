import { type Database, DeckNotFoundError } from "@arcanum/db";
import { z } from "zod";
import { getDb } from "./db.ts";
import { findUserId } from "./user.ts";

/** Answers a request about one of the user's own decks with JSON. */
export async function deckJson(
  params: Promise<{ id: string }>,
  find: (db: Database, ownerId: string, deckId: string) => Promise<unknown>,
): Promise<Response> {
  const ownerId = await findUserId();
  if (!ownerId)
    return Response.json({ error: "Sign in first" }, { status: 401 });
  const id = z.uuid().safeParse((await params).id);
  try {
    if (!id.success) throw new DeckNotFoundError();
    return Response.json(await find(getDb(), ownerId, id.data), {
      headers: { "cache-control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof DeckNotFoundError)
      return Response.json({ error: "Deck not found" }, { status: 404 });
    throw error;
  }
}
