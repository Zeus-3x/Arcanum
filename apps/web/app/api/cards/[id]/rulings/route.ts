import { cardRulings } from "@arcanum/db";
import { z } from "zod";
import { forUser } from "../../../../../src/deck-api.ts";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const id = z.guid().safeParse((await params).id);
  if (!id.success)
    return Response.json({ error: "Not a card ID" }, { status: 400 });
  return forUser("light", async (db) => {
    try {
      return Response.json(
        { rulings: await cardRulings(db, id.data) },
        { headers: { "cache-control": "private, max-age=3600" } },
      );
    } catch (error) {
      console.error("Rulings failed", error);
      return Response.json(
        { error: "Rulings are unavailable" },
        { status: 503 },
      );
    }
  });
}
