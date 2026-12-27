import { createTestDatabase } from "@arcanum/db/testing";
import { expect, it } from "vitest";
import { startJobs } from "./jobs.ts";

it("delivers a queued job to a worker", async () => {
  const database = await createTestDatabase();
  const boss = await startJobs(database.url);
  try {
    await boss.createQueue("test");
    const received = new Promise<unknown>((resolve) => {
      void boss.work("test", async ([job]) => resolve(job?.data));
    });
    await boss.send("test", { hello: "worker" });
    expect(await received).toEqual({ hello: "worker" });
  } finally {
    await boss.stop({ graceful: false });
    await database.close();
  }
});
