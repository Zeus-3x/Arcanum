import { z } from "zod";
import { deckJson } from "../../../../../src/deck-api.ts";
import { findSwaps } from "../../../../../src/find-swaps.ts";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const card = z
    .uuid()
    .safeParse(new URL(request.url).searchParams.get("card"));
  if (!card.success)
    return Response.json({ error: "Use card=<card ID>" }, { status: 400 });
  return deckJson(params, (db, ownerId, deckId) =>
    findSwaps(db, ownerId, deckId, card.data),
  );
}
