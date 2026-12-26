import { startJobs } from "./jobs.ts";

const boss = await startJobs();
console.log("Worker ready");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await boss.stop();
    process.exit(0);
  });
}
