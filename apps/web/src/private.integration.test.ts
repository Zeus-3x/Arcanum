import { globSync } from "node:fs";
import {
  createDeck,
  createSession,
  type Database,
  decks,
  loadDeck,
  userFor,
} from "@arcanum/db";
import { createTestDatabase } from "@arcanum/db/testing";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const browser = vi.hoisted(() => ({
  session: undefined as string | undefined,
  db: undefined as unknown,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "session" && browser.session
        ? { name, value: browser.session }
        : undefined,
    set: () => {},
  }),
}));
vi.mock("next/cache", () => ({ refresh: () => {}, revalidatePath: () => {} }));
vi.mock("./db.ts", () => ({ getDb: () => browser.db }));

const database = await createTestDatabase();
const db: Database = database.db;
browser.db = db;
afterAll(() => database.close());
vi.stubEnv("NODE_ENV", "production");
vi.stubEnv("ARCANUM_SINGLE_USER", undefined);
vi.stubEnv("SITE_URL", "http://localhost:4000");

/** Routes that anyone may use, as they show nothing or sign people in. Think twice before adding one. */
const PUBLIC = ["auth/callback/[provider]", "health"];
const API = `${import.meta.dirname}/../app/api/`;
const routes = globSync("**/route.ts", { cwd: API })
  .map((path) => path.replace(/\/route\.ts$/, ""))
  .filter((path) => !PUBLIC.includes(path));

let deckId: string;
let ann: string;
let bob: string;
let annSession: string;
let bobSession: string;
beforeAll(async () => {
  ann = await userFor(db, { provider: "google", subject: "1" });
  bob = await userFor(db, { provider: "google", subject: "2" });
  annSession = await createSession(db, ann);
  bobSession = await createSession(db, bob);
  ({ id: deckId } = await createDeck(db, ann, "Secret plans"));
});

const ID = "00000000-0000-4000-8000-000000000002";
/** What a route needs to get past its own checks, if anything. */
const QUERIES: Record<string, string> = {
  "cards/search": "?name=ring",
  "decks/[id]/export": "?format=backup",
  "decks/[id]/swaps": `?card=${ID}`,
};
async function call(path: string, session: string | undefined) {
  browser.session = session;
  const { GET, ...others } = await import(`${API}${path}/route.ts`);
  // Other methods would need tests of their own.
  expect(Object.keys(others)).toEqual([]);
  const response: Response = await GET(
    new Request(`http://localhost:4000/api/${path}${QUERIES[path] ?? ""}`),
    { params: Promise.resolve({ id: deckId }) },
  );
  return { status: response.status, body: await response.text() };
}

it("slows down someone who asks for far too much, and nobody else", async () => {
  const eve = await createSession(
    db,
    await userFor(db, { provider: "google", subject: "3" }),
  );
  const statuses = new Set<number>();
  for (let n = 0; n < 250; n++)
    statuses.add((await call("cards/[id]/rulings", eve)).status);
  expect([...statuses]).toEqual([200, 429]);
  expect((await call("cards/[id]/rulings", bobSession)).status).toBe(200);
});

it("finds the routes", () => {
  expect(routes).toContain("decks/[id]/export");
  expect(routes).toContain("account/export");
});

it.each(routes)("keeps %s private", async (path) => {
  expect((await call(path, undefined)).status).toBe(401);
  expect((await call(path, "made-up")).status).toBe(401);
  const others = await call(path, bobSession);
  expect(others.body).not.toContain("Secret plans");
  if (path.startsWith("decks/[id]/")) {
    expect(others.status).toBe(404);
    expect((await call(path, annSession)).status).toBe(200);
  }
});

/** Arguments that would work for the owner of the deck. */
const ACTIONS: Record<string, () => unknown[]> = {
  sendEdit: () => [deckId, 1, { type: "rename", name: "Taken" }],
  createDeckFromForm: () => {
    const form = new FormData();
    form.set("name", "New");
    return [{ name: "", list: "", errors: [] }, form];
  },
  startDeck: () => [
    { commander: "00000000-0000-4000-8000-000000000002", cards: [] },
  ],
  removeDeck: () => [deckId, 1],
  checkCollection: () => [{}],
  saveCollection: () => [{}],
  deleteCollection: () => [],
};

it("does nothing for people who are signed out, or with someone else's deck", async () => {
  const modules = [
    await import("./deck-actions.ts"),
    await import("./collection-actions.ts"),
  ];
  const actions = modules.flatMap((module) => Object.entries(module));
  expect(actions.map(([name]) => name).sort()).toEqual(
    Object.keys(ACTIONS).sort(),
  );
  browser.session = undefined;
  const before = await db.select().from(decks);
  for (const [name, action] of actions) {
    const run = action as (...args: unknown[]) => Promise<unknown>;
    const result = await run(...(ACTIONS[name]?.() ?? [])).catch(
      (error) => error.digest ?? error,
    );
    expect(JSON.stringify(result), name).toMatch(/sign-in|signed out/);
  }
  expect(await db.select().from(decks)).toEqual(before);

  browser.session = bobSession;
  const { sendEdit, removeDeck } = await import("./deck-actions.ts");
  for (const attempt of [
    () => sendEdit(deckId, 1, { type: "rename", name: "Taken" }),
    () => removeDeck(deckId, 1),
  ]) {
    const result = await attempt().catch((error) => error);
    expect(JSON.stringify(result)).not.toContain("Secret plans");
  }
  expect((await loadDeck(db, ann, deckId)).name).toBe("Secret plans");
});
