import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import {
  connectedProviders,
  connectIdentity,
  createSession,
  deleteUser,
  endAllSessions,
  endSession,
  sessionUser,
  userData,
  userFor,
} from "./accounts.ts";
import { createDeck, listDecks } from "./decks.ts";
import { localUser } from "./local-user.ts";
import { sessions, users } from "./schema.ts";
import { addTestCatalog, cardId } from "./test-cards.ts";
import { createTestDatabase } from "./testing.ts";

const database = await createTestDatabase();
const { db } = database;
afterAll(() => database.close());
beforeAll(() => addTestCatalog(db, [{ name: "Ring" }]));
beforeEach(async () => {
  await db.delete(users);
});

const ANN = { provider: "google", subject: "1" };
const BOB = { provider: "discord", subject: "1" };

it("gives each account one user, even when it signs in twice at once", async () => {
  const [ann, again] = await Promise.all([userFor(db, ANN), userFor(db, ANN)]);
  expect(again).toBe(ann);
  // The same number from another provider is someone else.
  expect(await userFor(db, BOB)).not.toBe(ann);
});

it("gives decks made without accounts to the first person only, and only if asked", async () => {
  const local = await localUser(db);
  expect(await userFor(db, BOB)).not.toBe(local);
  await db.delete(users);
  const keepLocalUser = true;
  await localUser(db);
  expect(await userFor(db, ANN, { keepLocalUser })).toBe(local);
  expect(await userFor(db, BOB, { keepLocalUser })).not.toBe(local);
  expect(await userFor(db, ANN)).toBe(local);
});

it("connects a second way to sign in, unless someone else has it", async () => {
  const ann = await userFor(db, ANN);
  expect(await connectIdentity(db, ann, BOB)).toBe("connected");
  expect(await connectIdentity(db, ann, BOB)).toBe("connected");
  expect(await userFor(db, BOB)).toBe(ann);
  expect(await connectedProviders(db, ann)).toEqual(["google", "discord"]);
  // Only one of each kind.
  expect(await connectIdentity(db, ann, { ...BOB, subject: "2" })).toBe(
    "taken",
  );
  const other = await userFor(db, { ...ANN, subject: "2" });
  expect(await connectIdentity(db, other, BOB)).toBe("taken");
  expect(await userFor(db, BOB)).toBe(ann);
});

it("keeps a browser signed in until it is away for too long", async () => {
  const ann = await userFor(db, ANN);
  const token = await createSession(db, ann);
  expect(await sessionUser(db, token)).toBe(ann);
  expect(await sessionUser(db, `${token}x`)).toBeUndefined();
  const [row] = await db.select().from(sessions);
  expect(row?.id).not.toContain(token);

  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);
  await db.update(sessions).set({ expiresAt: inDays(1) });
  expect(await sessionUser(db, token)).toBe(ann);
  const [used] = await db.select().from(sessions);
  expect(used?.expiresAt.getTime()).toBeGreaterThan(inDays(29).getTime());

  await db.update(sessions).set({ expiresAt: inDays(-1) });
  expect(await sessionUser(db, token)).toBeUndefined();
  // Signing in again clears old ones.
  await createSession(db, ann);
  expect(await db.select().from(sessions)).toHaveLength(1);
});

it("signs out of one browser, or of all", async () => {
  const ann = await userFor(db, ANN);
  const bob = await userFor(db, BOB);
  const tokens: string[] = [];
  for (const user of [ann, ann, ann, bob])
    tokens.push(await createSession(db, user));
  const signedIn = () =>
    Promise.all(tokens.map(async (token) => !!(await sessionUser(db, token))));
  await endSession(db, tokens[0] ?? "");
  expect(await signedIn()).toEqual([false, true, true, true]);
  await endAllSessions(db, ann);
  expect(await signedIn()).toEqual([false, false, false, true]);
});

it("hands over everything about a user, and deletes it without touching others", async () => {
  const ann = await userFor(db, ANN);
  const bob = await userFor(db, BOB);
  const ring = { oracleId: cardId("Ring"), quantity: 1 };
  for (const owner of [ann, bob])
    await createDeck(db, owner, `Deck of ${owner}`, {
      commanders: [],
      cards: [ring],
    });
  const token = await createSession(db, ann);
  const data = await userData(db, ann);
  expect(data).toMatchObject({
    connected: [{ provider: "google", id: "1" }],
    decks: [
      {
        deck: { name: `Deck of ${ann}` },
        history: [{ number: 1, cards: [{ ...ring, zone: "main" }] }],
      },
    ],
    collection: [],
  });
  expect(JSON.stringify(data)).not.toContain(bob);

  await deleteUser(db, ann);
  expect(await sessionUser(db, token)).toBeUndefined();
  expect(await listDecks(db, ann)).toEqual([]);
  expect(await db.select().from(users).where(eq(users.id, ann))).toEqual([]);
  expect(await listDecks(db, bob)).toHaveLength(1);
  // Signing in again starts afresh.
  expect(await userFor(db, ANN)).not.toBe(ann);
});
