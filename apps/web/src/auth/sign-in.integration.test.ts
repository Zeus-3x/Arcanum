import { type Database, identities, sessions, users } from "@arcanum/db";
import { createTestDatabase } from "@arcanum/db/testing";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { startFakeProvider } from "../../e2e/fake-provider.ts";

const jar = new Map<string, string>();
const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) } : undefined,
    set: (name: string, value: string, options: { maxAge?: number }) => {
      if (options.maxAge === 0) jar.delete(name);
      else jar.set(name, value);
    },
  }),
}));
vi.mock("../db.ts", () => ({ getDb: () => state.db }));

const database = await createTestDatabase();
const db: Database = database.db;
state.db = db;
const SITE = "http://localhost:4000";
const fake = await startFakeProvider(34_567);
afterAll(async () => {
  fake.close();
  await database.close();
});
vi.stubEnv("NODE_ENV", "production");
vi.stubEnv("ARCANUM_SINGLE_USER", undefined);
vi.stubEnv("SITE_URL", SITE);
for (const name of ["GOOGLE", "DISCORD"]) {
  vi.stubEnv(`AUTH_${name}_ID`, name.toLowerCase());
  vi.stubEnv(`AUTH_${name}_SECRET`, "secret");
  vi.stubEnv(`AUTH_${name}_ISSUER`, fake.issuer);
}
const { GET } = await import("../../app/api/auth/callback/[provider]/route.ts");
const actions = await import("../auth-actions.ts");
const { findUserId } = await import("../user.ts");

beforeEach(async () => {
  jar.clear();
  await db.delete(users);
});

type Provider = "google" | "discord";
/** Runs an action that ends by sending the browser somewhere, and returns where. */
async function redirectOf(run: () => Promise<void>): Promise<string> {
  try {
    await run();
  } catch (error) {
    const [, , address] = String((error as { digest?: string }).digest).split(
      ";",
    );
    if (address) return address;
    throw error;
  }
  throw new Error("It did not redirect");
}
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};
/** Presses a sign-in button and picks an account. Returns the address the provider sends the browser to. */
async function visit(
  provider: Provider,
  account: string,
  action: (data: FormData) => Promise<void> = actions.signIn,
  next = "/collection",
) {
  const start = new URL(
    await redirectOf(() => action(form({ provider, next }))),
  );
  start.searchParams.set("account", account);
  const answer = await fetch(start, { redirect: "manual" });
  return answer.headers.get("location") ?? "";
}
async function comeBack(address: string, provider: Provider) {
  const response = await GET(new Request(address), {
    params: Promise.resolve({ provider }),
  });
  return response.headers.get("location")?.replace(SITE, "");
}
const enter = async (provider: Provider, account: string) =>
  comeBack(await visit(provider, account), provider);

it("signs in with each provider, and keeps only the account's ID", async () => {
  expect(await enter("google", "101")).toBe("/collection");
  const ann = await findUserId();
  expect(ann).toBeDefined();
  expect(await enter("discord", "101")).toBe("/collection");
  expect(await findUserId()).not.toBe(ann);
  expect(await enter("google", "101")).toBe("/collection");
  expect(await findUserId()).toBe(ann);
  // Each sign-in replaces the one before it in this browser.
  expect(await db.select().from(sessions)).toHaveLength(1);
  expect(JSON.stringify(await db.select().from(identities))).not.toContain(
    "secret-name",
  );
});

it("refuses an answer that this browser did not ask for", async () => {
  const theirs = await visit("google", "666");
  jar.clear();
  expect(await comeBack(theirs, "google")).toBe("/sign-in?problem=expired");

  // Now with a sign-in of its own under way, so only the state differs.
  await visit("google", "101");
  expect(await comeBack(theirs, "google")).toBe("/sign-in?problem=failed");
  // The failed try used it up.
  expect(await comeBack(theirs, "google")).toBe("/sign-in?problem=expired");

  await visit("google", "101");
  expect(await comeBack(theirs, "discord")).toBe("/sign-in?problem=expired");
  expect(await findUserId()).toBeUndefined();
});

it("uses each answer once", async () => {
  const address = await visit("google", "101");
  const flow = new Map(jar);
  expect(await comeBack(address, "google")).toBe("/collection");
  jar.clear();
  for (const [name, value] of flow) jar.set(name, value);
  expect(await comeBack(address, "google")).toBe("/sign-in?problem=failed");
});

it("says when someone changes their mind, and never leaves the site", async () => {
  expect(await enter("google", "nobody")).toBe("/sign-in?problem=cancelled");
  for (const next of [
    "//evil.example",
    "https://evil.example",
    "/\\evil.example",
  ])
    expect(
      await comeBack(
        await visit("google", "101", actions.signIn, next),
        "google",
      ),
    ).toBe("/");
});

it("connects a second account only for the person who asked", async () => {
  await enter("google", "101");
  const ann = await findUserId();
  expect(
    await comeBack(await visit("discord", "202", actions.connect), "discord"),
  ).toBe("/account");
  await redirectOf(actions.signOut);
  expect(await findUserId()).toBeUndefined();
  await enter("discord", "202");
  expect(await findUserId()).toBe(ann);

  await enter("google", "303");
  const bob = await findUserId();
  expect(
    await comeBack(await visit("discord", "202", actions.connect), "discord"),
  ).toBe("/account?problem=taken");
  expect(await findUserId()).toBe(bob);

  // Someone else signs in before the answer arrives.
  const late = await visit("discord", "404", actions.connect);
  const flow = jar.get("sign-in") ?? "";
  await enter("google", "101");
  jar.set("sign-in", flow);
  expect(await comeBack(late, "discord")).toBe("/sign-in?problem=expired");

  await redirectOf(actions.signOut);
  expect(
    await redirectOf(() => actions.connect(form({ provider: "google" }))),
  ).toBe("/sign-in?next=%2Faccount");
});

it("deletes the account", async () => {
  await enter("google", "101");
  expect(await redirectOf(actions.deleteAccount)).toBe(
    "/sign-in?problem=deleted",
  );
  expect(await db.select().from(users)).toEqual([]);
  expect(await findUserId()).toBeUndefined();
});
