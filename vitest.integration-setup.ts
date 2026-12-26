import { connect } from "@arcanum/db";
import { applyMigrations } from "@arcanum/db/migrate";
import type { TestProject } from "vitest/node";

export default async function setup(project: TestProject) {
  const url = project.config.env.DATABASE_URL;
  if (!url)
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  const name = new URL(url).pathname.slice(1);
  if (!/^\w+_test$/.test(name))
    throw new Error(`Refusing to use ${name} as a test database`);

  const admin = connect();
  try {
    const existing = await admin.$client.query(
      "select 1 from pg_database where datname = $1",
      [name],
    );
    if (existing.rowCount === 0)
      await admin.$client.query(`create database "${name}"`);
  } finally {
    await admin.$client.end();
  }
  await applyMigrations(url);
}
