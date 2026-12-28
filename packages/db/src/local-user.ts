import type { Database } from "./index.ts";
import { users } from "./schema.ts";

export const LOCAL_USER = "00000000-0000-4000-8000-000000000001";

/** The one user of a copy of Arcanum that runs without accounts. Never use it on a public server. */
export async function localUser(db: Database): Promise<string> {
  await db.insert(users).values({ id: LOCAL_USER }).onConflictDoNothing();
  return LOCAL_USER;
}
