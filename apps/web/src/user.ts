import { localUser } from "@arcanum/db";
import { getDb } from "./db.ts";

/** Everyone is the same user until there are accounts, so refuse to run that way by accident. */
export async function currentUserId(): Promise<string> {
  if (
    process.env.NODE_ENV !== "development" &&
    process.env.ARCANUM_SINGLE_USER !== "true"
  )
    throw new Error(
      "Decks need accounts, which do not exist yet. For private use, set ARCANUM_SINGLE_USER=true.",
    );
  return localUser(getDb());
}
