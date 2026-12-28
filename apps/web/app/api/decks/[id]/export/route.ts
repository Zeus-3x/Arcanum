import { DeckNotFoundError, loadDeck } from "@arcanum/db";
import { z } from "zod";
import { forUser } from "../../../../../src/deck-api.ts";
import {
  attachment,
  EXPORT_FORMATS,
  exportDeck,
} from "../../../../../src/export-deck.ts";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const format = z
    .enum(EXPORT_FORMATS)
    .safeParse(new URL(request.url).searchParams.get("format"));
  if (!format.success)
    return Response.json(
      { error: `Use format=${EXPORT_FORMATS.join(", ")}` },
      { status: 400 },
    );
  return forUser("light", async (db, ownerId) => {
    const id = z.uuid().safeParse((await params).id);
    try {
      if (!id.success) throw new DeckNotFoundError();
      const { body, type, fileName } = exportDeck(
        await loadDeck(db, ownerId, id.data),
        format.data,
      );
      return new Response(body, {
        headers: {
          "content-type": type,
          "content-disposition": attachment(fileName),
          "cache-control": "private, no-store",
          "x-content-type-options": "nosniff",
        },
      });
    } catch (error) {
      if (error instanceof DeckNotFoundError)
        return Response.json({ error: "Deck not found" }, { status: 404 });
      throw error;
    }
  });
}
