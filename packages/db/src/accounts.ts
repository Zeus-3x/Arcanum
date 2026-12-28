import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, lte, sql } from "drizzle-orm";
import { listDecks, loadDeck } from "./decks.ts";
import type { Database, Transaction } from "./index.ts";
import { LOCAL_USER } from "./local-user.ts";
import {
  collectionImports,
  collectionItems,
  deckEntries,
  decks,
  deckVersions,
  identities,
  sessions,
  users,
} from "./schema.ts";

export interface Identity {
  provider: string;
  subject: string;
}

const userOf = async (
  db: Database | Transaction,
  { provider, subject }: Identity,
) => {
  const [found] = await db
    .select({ userId: identities.userId })
    .from(identities)
    .where(
      and(eq(identities.provider, provider), eq(identities.subject, subject)),
    );
  return found?.userId;
};

/** The user who signs in with this account. Someone new gets a new user. */
export async function userFor(
  db: Database,
  identity: Identity,
  {
    keepLocalUser = false,
  }: {
    /**
     * Gives the first person to sign in the decks and collection made without accounts. Only for a private
     * copy: on a public server, that would be a stranger.
     */
    keepLocalUser?: boolean;
  } = {},
): Promise<string> {
  return db.transaction(async (tx) => {
    // Two sign-ins at once must not make two users for one person.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('arcanum sign-in'))`,
    );
    const known = await userOf(tx, identity);
    if (known) return known;
    let userId: string | undefined;
    if (keepLocalUser) {
      const taken = await tx.select().from(identities).limit(1);
      if (taken.length === 0) {
        await tx.insert(users).values({ id: LOCAL_USER }).onConflictDoNothing();
        userId = LOCAL_USER;
      }
    }
    if (!userId) {
      const [created] = await tx.insert(users).values({}).returning();
      if (!created) throw new Error("Could not create the user");
      userId = created.id;
    }
    await tx.insert(identities).values({ ...identity, userId });
    return userId;
  });
}

/** Adds another way to sign in. Refused if someone else uses it, or if the user already has one of that kind. */
export async function connectIdentity(
  db: Database,
  userId: string,
  identity: Identity,
): Promise<"connected" | "taken"> {
  await db
    .insert(identities)
    .values({ ...identity, userId })
    .onConflictDoNothing();
  return (await userOf(db, identity)) === userId ? "connected" : "taken";
}

/** The kinds of account a user signs in with, oldest first. */
export async function connectedProviders(
  db: Database,
  userId: string,
): Promise<string[]> {
  const rows = await db
    .select({ provider: identities.provider })
    .from(identities)
    .where(eq(identities.userId, userId))
    .orderBy(asc(identities.createdAt));
  return rows.map(({ provider }) => provider);
}

/** People stay signed in until they have been away for this long. */
const SESSION_DAYS = 30;
const DAY = 86_400_000;
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const expiry = () => new Date(Date.now() + SESSION_DAYS * DAY);

/** Signs a browser in. The token is a secret for its cookie, and cannot be read back later. */
export async function createSession(
  db: Database,
  userId: string,
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.delete(sessions).where(lte(sessions.expiresAt, new Date()));
  await db
    .insert(sessions)
    .values({ id: hash(token), userId, expiresAt: expiry() });
  return token;
}

/** Who is signed in with this token, if it is still good. */
export async function sessionUser(
  db: Database,
  token: string,
): Promise<string | undefined> {
  const id = hash(token);
  const [session] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date())));
  if (!session) return undefined;
  // Once a day is enough to notice that someone is still around.
  if (session.expiresAt.getTime() < Date.now() + (SESSION_DAYS - 1) * DAY)
    await db
      .update(sessions)
      .set({ expiresAt: expiry() })
      .where(eq(sessions.id, id));
  return session.userId;
}

export async function endSession(db: Database, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, hash(token)));
}

/** Signs the user out of every browser. */
export async function endAllSessions(
  db: Database,
  userId: string,
): Promise<void> {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

/** Deletes a user with everything they have: ways to sign in, decks, history and collection. */
export async function deleteUser(db: Database, userId: string): Promise<void> {
  await db.delete(users).where(eq(users.id, userId));
}

/** Everything stored about a user, for them to download. */
export async function userData(db: Database, userId: string) {
  const [connected, summaries, versions, entries, collection, imports] =
    await Promise.all([
      db
        .select({
          provider: identities.provider,
          id: identities.subject,
          since: identities.createdAt,
        })
        .from(identities)
        .where(eq(identities.userId, userId)),
      listDecks(db, userId),
      db
        .select({ version: deckVersions })
        .from(deckVersions)
        .innerJoin(decks, eq(decks.id, deckVersions.deckId))
        .where(eq(decks.ownerId, userId))
        .orderBy(deckVersions.deckId, deckVersions.number),
      db
        .select({ entry: deckEntries })
        .from(deckEntries)
        .innerJoin(decks, eq(decks.id, deckEntries.deckId))
        .where(eq(decks.ownerId, userId)),
      db
        .select()
        .from(collectionItems)
        .where(eq(collectionItems.ownerId, userId)),
      db
        .select()
        .from(collectionImports)
        .where(eq(collectionImports.ownerId, userId)),
    ]);
  const cardsOf = Map.groupBy(
    entries,
    ({ entry }) => `${entry.deckId} ${entry.version}`,
  );
  const history = Map.groupBy(versions, ({ version }) => version.deckId);
  return {
    connected,
    decks: await Promise.all(
      summaries.map(async ({ id }) => ({
        deck: await loadDeck(db, userId, id),
        history: (history.get(id) ?? []).map(
          ({ version: { deckId, ...version } }) => ({
            ...version,
            cards: (cardsOf.get(`${deckId} ${version.number}`) ?? []).map(
              ({ entry: { oracleId, zone, quantity } }) => ({
                oracleId,
                zone,
                quantity,
              }),
            ),
          }),
        ),
      })),
    ),
    collection: collection.map(({ ownerId: _, ...item }) => item),
    imports: imports.map(({ ownerId: _, ...item }) => item),
  };
}
