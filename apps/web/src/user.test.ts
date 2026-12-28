import { afterEach, expect, it, vi } from "vitest";
import { isSingleUser, safePath, siteUrl } from "./auth/config.ts";

afterEach(() => vi.unstubAllEnvs());

const names = ["SITE_URL", "ARCANUM_SINGLE_USER", "AUTH_GOOGLE_ID"];
const on = (mode: string, set: Record<string, string> = {}) => {
  vi.stubEnv("NODE_ENV", mode);
  for (const name of [...names, "AUTH_GOOGLE_SECRET", "AUTH_DISCORD_ID"])
    vi.stubEnv(name, set[name]);
};

it("refuses to share one user on a production server by accident", () => {
  on("production");
  expect(isSingleUser()).toBe(false);
  on("production", { ARCANUM_SINGLE_USER: "true" });
  expect(isSingleUser()).toBe(true);
});

it("needs no account on your own computer until sign-in is set up", () => {
  on("development");
  expect(isSingleUser()).toBe(true);
  on("development", { AUTH_GOOGLE_ID: "id" });
  expect(isSingleUser()).toBe(true);
  on("development", { AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "secret" });
  expect(isSingleUser()).toBe(false);
});

it("never guesses the address of a public site", () => {
  on("production");
  expect(siteUrl).toThrow("SITE_URL");
  on("development");
  expect(siteUrl().origin).toBe("http://localhost:3000");
});

it("only returns to pages of this site", () => {
  expect(safePath("/decks/1?tab=guide")).toBe("/decks/1?tab=guide");
  for (const path of [
    undefined,
    "",
    "decks",
    "//evil.example/a",
    "/\\evil.example",
    "/\t/evil.example",
    "https://evil.example",
    "javascript:alert(1)",
  ])
    expect(safePath(path)).toBe("/");
});
