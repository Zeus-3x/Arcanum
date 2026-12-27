import { DeckNotFoundError } from "@arcanum/db";
import { z } from "zod";
import { getDb } from "../../../../../src/db.ts";
import { findSwaps } from "../../../../../src/find-swaps.ts";
import { findUserId } from "../../../../../src/user.ts";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const card = z
    .uuid()
    .safeParse(new URL(request.url).searchParams.get("card"));
  if (!card.success)
    return Response.json({ error: "Use card=<card ID>" }, { status: 400 });
  const ownerId = await findUserId();
  if (!ownerId)
    return Response.json({ error: "Sign in first" }, { status: 401 });
  const id = z.uuid().safeParse((await params).id);
  try {
    if (!id.success) throw new DeckNotFoundError();
    return Response.json(
      await findSwaps(getDb(), ownerId, id.data, card.data),
      {
        headers: { "cache-control": "private, no-store" },
      },
    );
  } catch (error) {
    if (error instanceof DeckNotFoundError)
      return Response.json({ error: "Deck not found" }, { status: 404 });
    throw error;
  }
}
