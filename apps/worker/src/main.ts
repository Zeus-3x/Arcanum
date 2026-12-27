import { connect } from "@arcanum/db";
import { importLatest, scheduleCatalogUpdates } from "./catalog/update.ts";
import { startJobs } from "./jobs.ts";

const db = connect();
const boss = await startJobs();
await scheduleCatalogUpdates(boss, () => importLatest(db));
console.log("Worker ready");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    // Long enough for a card update to finish. One that is cut off is cleaned up next time.
    await boss.stop({ timeout: 60_000 });
    await db.$client.end();
    process.exit(0);
  });
}
