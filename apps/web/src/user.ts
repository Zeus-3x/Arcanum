import { localUser, sessionUser } from "@arcanum/db";
import { redirect } from "next/navigation";
import { cache } from "react";
import { isSingleUser } from "./auth/config.ts";
import { sessionToken } from "./auth/cookies.ts";
import { getDb } from "./db.ts";

/** Who is asking, or undefined if nobody is signed in. Looked up once per request. */
export const findUserId = cache(async (): Promise<string | undefined> => {
  if (isSingleUser()) return localUser(getDb());
  const token = await sessionToken();
  return token ? sessionUser(getDb(), token) : undefined;
});

/** Who is asking. Someone who is not signed in goes to the sign-in page, and then back to `from`. */
export async function currentUserId(from = "/"): Promise<string> {
  return (
    (await findUserId()) ??
    redirect(
      from === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(from)}`,
    )
  );
}
