import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const envFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (!process.env.DATABASE_URL && existsSync(envFile))
  process.loadEnvFile(envFile);
if (!process.env.DATABASE_URL)
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
const database = new URL(process.env.DATABASE_URL);
if (!database.pathname.endsWith("_e2e_test")) database.pathname += "_e2e_test";
process.env.DATABASE_URL = database.href;

const port = 3218;

/** Runs the production build against its own database. Uses the Chrome that is already installed. */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  timeout: 15_000,
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "retain-on-failure",
    actionTimeout: 5_000,
  },
  // Without accounts everyone is one user, so the collection test waits for the others to finish.
  projects: [
    {
      name: "accounts",
      testMatch: "accounts.spec.ts",
      use: {
        ...devices["Pixel 7"],
        channel: "chrome",
        baseURL: `http://localhost:${port + 1}`,
      },
    },
    {
      name: "collection",
      testMatch: "collection.spec.ts",
      dependencies: ["desktop", "phone"],
      use: { ...devices["Desktop Chrome"], channel: "chrome" },
    },
    {
      name: "desktop",
      testIgnore: ["collection.spec.ts", "accounts.spec.ts"],
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "phone",
      testIgnore: ["collection.spec.ts", "accounts.spec.ts"],
      use: { ...devices["Pixel 7"], channel: "chrome" },
    },
  ],
  webServer: [
    {
      command: `node e2e/prepare-database.ts && npm start -- -p ${port}`,
      url: `http://localhost:${port}/api/health`,
      env: { DATABASE_URL: database.href, ARCANUM_SINGLE_USER: "true" },
      stdout: "ignore",
    },
    {
      command: `node e2e/fake-provider.ts ${port + 2}`,
      url: `http://localhost:${port + 2}/.well-known/openid-configuration`,
    },
    // The same site with accounts.
    {
      command: `npm start -- -p ${port + 1}`,
      url: `http://localhost:${port + 1}/sign-in`,
      env: {
        DATABASE_URL: database.href,
        ARCANUM_SINGLE_USER: "",
        SITE_URL: `http://localhost:${port + 1}`,
        ...Object.fromEntries(
          ["GOOGLE", "DISCORD"].flatMap((name) => [
            [`AUTH_${name}_ID`, name.toLowerCase()],
            [`AUTH_${name}_SECRET`, "secret"],
            [`AUTH_${name}_ISSUER`, `http://localhost:${port + 2}`],
          ]),
        ),
      },
      stdout: "ignore",
    },
  ],
});
