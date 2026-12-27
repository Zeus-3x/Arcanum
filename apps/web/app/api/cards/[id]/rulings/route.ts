import { cardRulings } from "@arcanum/db";
import { z } from "zod";
import { getDb } from "../../../../../src/db.ts";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const id = z.guid().safeParse((await params).id);
  if (!id.success)
    return Response.json({ error: "Not a card ID" }, { status: 400 });
  try {
    return Response.json(
      { rulings: await cardRulings(getDb(), id.data) },
      { headers: { "cache-control": "public, max-age=3600" } },
    );
  } catch (error) {
    console.error("Rulings failed", error);
    return Response.json({ error: "Rulings are unavailable" }, { status: 503 });
  }
}
