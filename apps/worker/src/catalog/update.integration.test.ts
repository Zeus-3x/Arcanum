import { createTestDatabase } from "@arcanum/db/testing";
import { expect, it, vi } from "vitest";
import { startJobs } from "../jobs.ts";
import { CATALOG_UPDATE, runAll, scheduleCatalogUpdates } from "./update.ts";

it("updates on start, retries a failure, and is scheduled daily", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  const database = await createTestDatabase();
  const boss = await startJobs(database.url);
  try {
    const update = vi
      .fn(async () => undefined)
      .mockRejectedValueOnce(new Error("Scryfall is down"));
    await scheduleCatalogUpdates(boss, update, 1);
    // A second worker starting does not add a second update.
    await boss.send(CATALOG_UPDATE);
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(2), {
      timeout: 15_000,
      interval: 100,
    });
    expect(await boss.getSchedules(CATALOG_UPDATE)).toMatchObject([
      { cron: "17 23 * * *", timezone: "UTC" },
    ]);
  } finally {
    await boss.stop({ graceful: false });
    await database.close();
    vi.restoreAllMocks();
  }
});

it("still updates the rest when one part fails", async () => {
  const rulings = vi.fn(async () => "new");
  const cards = async () => {
    throw new Error("Damaged file");
  };
  await expect(runAll({ cards, rulings })).rejects.toMatchObject({
    errors: [{ message: "Updating cards failed" }],
  });
  expect(rulings).toHaveBeenCalled();
});
