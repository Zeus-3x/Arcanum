import { existsSync } from "node:fs";
import { defineConfig } from "vitest/config";

if (!process.env.DATABASE_URL && existsSync(".env"))
  process.loadEnvFile(".env");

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
        },
      },
    ],
  },
});
