import { afterAll, expect, it } from "vitest";
import { catalogSnapshots, connect } from "./index.ts";

const db = connect();
afterAll(() => db.$client.end());

class Rollback extends Error {}

it("allows only one published catalog snapshot", async () => {
  const row = {
    source: "test",
    sourceUpdatedAt: new Date(),
    sha256: "x",
    status: "published" as const,
  };
  await expect(
    db.transaction(async (tx) => {
      await tx.delete(catalogSnapshots);
      const [saved] = await tx.insert(catalogSnapshots).values(row).returning();
      expect(saved?.status).toBe("published");
      await expect(
        tx.transaction((inner) => inner.insert(catalogSnapshots).values(row)),
      ).rejects.toMatchObject({
        cause: { constraint: "one_published_snapshot" },
      });
      throw new Rollback();
    }),
  ).rejects.toThrow(Rollback);
});
