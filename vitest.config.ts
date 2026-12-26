import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

if (!process.env.DATABASE_URL && existsSync(".env"))
  process.loadEnvFile(".env");

/** Integration tests get their own database, created by the global setup. */
function testDatabaseUrl(): string {
  if (!process.env.DATABASE_URL) return "";
  const url = new URL(process.env.DATABASE_URL);
  url.pathname += "_test";
  return url.href;
}

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["{packages,apps}/*/src/**/*.test.ts"],
          exclude: ["**/*.integration.test.ts"],
        },
      },
      {
        test: {
          name: "integration",
          include: ["{packages,apps}/*/src/**/*.integration.test.ts"],
          testTimeout: 30_000,
          globalSetup: "./vitest.integration-setup.ts",
          env: { DATABASE_URL: testDatabaseUrl() },
        },
      },
    ],
  },
});
