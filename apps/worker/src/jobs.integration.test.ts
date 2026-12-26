import { expect, it } from "vitest";
import { startJobs } from "./jobs.ts";

it("delivers a queued job to a worker", async () => {
  const boss = await startJobs("pgboss_test");
  try {
    const queue = `test-${crypto.randomUUID()}`;
    await boss.createQueue(queue);
    const received = new Promise<unknown>((resolve) => {
      void boss.work(queue, async ([job]) => resolve(job?.data));
    });
    await boss.send(queue, { hello: "worker" });
    expect(await received).toEqual({ hello: "worker" });
    await boss.deleteQueue(queue);
  } finally {
    await boss.stop({ graceful: false });
  }
});
