import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { connect } from "./index.ts";

export async function applyMigrations(url?: string): Promise<void> {
  const db = connect(url);
  try {
    await migrate(db, {
      migrationsFolder: fileURLToPath(
        new URL("../migrations", import.meta.url),
      ),
    });
  } finally {
    await db.$client.end();
  }
}

if (import.meta.main) {
  await applyMigrations();
  console.log("Migrations applied");
}
