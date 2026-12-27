import { randomUUID } from "node:crypto";
import { connect, databaseUrl } from "./index.ts";

export { addTestCatalog, cardId, printingId } from "./test-cards.ts";

const COPY = /_[0-9a-f]{32}_copy$/;

/** These helpers delete databases, so they refuse any that is not named for tests. */
function assertTestDatabase(name: string) {
  if (!/^\w+_test$/.test(name))
    throw new Error(`${name} is not a test database`);
}

async function asAdmin(
  run: (
    query: (
      text: string,
      values?: string[],
    ) => Promise<{ rows: { datname: string }[] }>,
  ) => Promise<void>,
) {
  const url = new URL(databaseUrl());
  url.pathname = "/postgres";
  const admin = connect(url.href);
  try {
    await run((text, values) => admin.$client.query(text, values));
  } finally {
    await admin.$client.end();
  }
}

/** A private, migrated, empty database for one test file. */
export async function createTestDatabase() {
  const url = new URL(databaseUrl());
  const template = url.pathname.slice(1);
  assertTestDatabase(template);
  const name = `${template}_${randomUUID().replaceAll("-", "")}_copy`;
  await asAdmin(
    async (query) =>
      void (await query(`create database "${name}" template "${template}"`)),
  );
  url.pathname = name;
  const db = connect(url.href);
  return {
    db,
    url: url.href,
    async close() {
      await db.$client.end();
      await asAdmin(
        async (query) => void (await query(`drop database "${name}"`)),
      );
    },
  };
}

/** Rebuilds the empty database that test files copy. Assumes one test run at a time. */
export async function recreateTemplate(templateUrl: string) {
  const template = new URL(templateUrl).pathname.slice(1);
  assertTestDatabase(template);
  await asAdmin(async (query) => {
    // Copies are only left behind when a test run is killed.
    const { rows } = await query("select datname from pg_database");
    const leftovers = rows
      .map((row) => row.datname)
      .filter((name) => name.startsWith(`${template}_`) && COPY.test(name));
    for (const name of leftovers)
      await query(`drop database "${name}" with (force)`);
    await query(`drop database if exists "${template}"`);
    await query(`create database "${template}"`);
  });
}
