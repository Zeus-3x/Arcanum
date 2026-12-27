import { applyMigrations } from "@arcanum/db/migrate";
import { recreateTemplate } from "@arcanum/db/testing";
import type { TestProject } from "vitest/node";

export default async function setup(project: TestProject) {
  const url = project.config.env.DATABASE_URL;
  if (!url)
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  await recreateTemplate(url);
  await applyMigrations(url);
}
