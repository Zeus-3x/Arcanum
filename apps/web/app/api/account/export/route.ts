import { userData } from "@arcanum/db";
import { getDb } from "../../../../src/db.ts";
import { attachment, exportDeck } from "../../../../src/export-deck.ts";
import { findUserId } from "../../../../src/user.ts";

/** Everything stored about the user, as one file. */
export async function GET() {
  const userId = await findUserId();
  if (!userId)
    return Response.json({ error: "Sign in first" }, { status: 401 });
  const { decks, ...data } = await userData(getDb(), userId);
  const file = {
    format: "arcanum-account",
    formatVersion: 1,
    exportedAt: new Date(),
    ...data,
    decks: decks.map(({ deck, history }) => ({
      backup: JSON.parse(exportDeck(deck, "backup").body),
      history,
    })),
  };
  return new Response(`${JSON.stringify(file, null, 2)}\n`, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": attachment("arcanum-data.json"),
      "cache-control": "private, no-store",
    },
  });
}
