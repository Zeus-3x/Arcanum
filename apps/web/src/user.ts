import { localUser } from "@arcanum/db";
import { getDb } from "./db.ts";

/** Everyone is the same user until there are accounts, so nobody is signed in unless that is clearly intended. */
export async function findUserId(): Promise<string | undefined> {
  if (
    process.env.NODE_ENV !== "development" &&
    process.env.ARCANUM_SINGLE_USER !== "true"
  )
    return undefined;
  return localUser(getDb());
}

export async function currentUserId(): Promise<string> {
  const id = await findUserId();
  if (!id)
    throw new Error(
      "Decks and collections need accounts, which do not exist yet. For private use, set ARCANUM_SINGLE_USER=true.",
    );
  return id;
}
