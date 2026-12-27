import { databaseUrl } from "@arcanum/db";
import { PgBoss } from "pg-boss";

export async function startJobs(
  connectionString = databaseUrl(),
): Promise<PgBoss> {
  const boss = new PgBoss(connectionString);
  boss.on("error", (error) => console.error("Job queue error", error));
  await boss.start();
  return boss;
}
