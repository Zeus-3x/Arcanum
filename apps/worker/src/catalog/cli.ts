import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { catalogSnapshots, connect, type Database } from "@arcanum/db";
import { desc } from "drizzle-orm";
import { downloadCatalog } from "./download.ts";
import { importCatalog } from "./import.ts";
import { publishedSnapshot, rollback } from "./snapshots.ts";

const USAGE = `Usage: npm run catalog -- <command>

  import                                    Download and publish the latest Scryfall cards
  import --file <path> --updated-at <date>  Use a file you already have
  rollback                                  Return to the previous catalog
  status                                    Show recent imports`;

async function importLatest(db: Database) {
  const directory = await mkdtemp(join(tmpdir(), "catalog-"));
  try {
    const current = await publishedSnapshot(db);
    const file = await downloadCatalog(directory, current?.sourceUpdatedAt);
    return file ? await importCatalog(db, file) : "Already up to date";
  } finally {
    await rm(directory, { recursive: true });
  }
}

async function main(db: Database) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { file: { type: "string" }, "updated-at": { type: "string" } },
  });
  switch (positionals[0]) {
    case "import": {
      if (!values.file) return importLatest(db);
      const updatedAt = new Date(values["updated-at"] ?? "");
      if (Number.isNaN(updatedAt.getTime()))
        throw new Error("--file needs a valid --updated-at date");
      // npm changes the working directory; INIT_CWD is where the command was typed.
      const path = resolve(process.env.INIT_CWD ?? ".", values.file);
      return importCatalog(db, {
        path,
        source: "scryfall:default_cards",
        updatedAt,
      });
    }
    case "rollback":
      return `Published ${await rollback(db)}`;
    case "status":
      return db
        .select()
        .from(catalogSnapshots)
        .orderBy(desc(catalogSnapshots.createdAt))
        .limit(10);
    default:
      process.exitCode = 1;
      return USAGE;
  }
}

const db = connect();
try {
  console.log(await main(db));
} finally {
  await db.$client.end();
}
