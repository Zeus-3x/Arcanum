import { DeckNotFoundError, loadDeck } from "@arcanum/db";
import { z } from "zod";
import { getDb } from "../../../../../src/db.ts";
import {
  attachment,
  EXPORT_FORMATS,
  exportDeck,
} from "../../../../../src/export-deck.ts";
import { findUserId } from "../../../../../src/user.ts";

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
  const ownerId = await findUserId();
  if (!ownerId)
    return Response.json({ error: "Sign in to export decks" }, { status: 401 });
  const id = z.uuid().safeParse((await params).id);
  try {
    if (!id.success) throw new DeckNotFoundError();
    const { body, type, fileName } = exportDeck(
      await loadDeck(getDb(), ownerId, id.data),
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
}
