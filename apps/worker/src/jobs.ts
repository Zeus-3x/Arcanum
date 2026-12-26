import { databaseUrl } from "@arcanum/db";
import { PgBoss } from "pg-boss";

export async function startJobs(schema = "pgboss"): Promise<PgBoss> {
  const boss = new PgBoss({ connectionString: databaseUrl(), schema });
  boss.on("error", (error) => console.error("Job queue error", error));
  await boss.start();
  return boss;
}
