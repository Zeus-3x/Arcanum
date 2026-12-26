import { cards, catalogSnapshots, connect, findCardsByName } from "@arcanum/db";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";

const db = connect();
afterAll(() => db.$client.end());

// Rolled back, so this cannot disturb other tests sharing the database.
class Rollback extends Error {}
let found: Map<string, { oracleId: string; name: string }>;

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

beforeAll(async () => {
  const run = db.transaction(async (tx) => {
    // Other test files use this table at the same time.
    await tx.execute(sql`lock table ${catalogSnapshots} in exclusive mode`);
    await tx.delete(catalogSnapshots);
    const add = async (
      status: "published" | "retired",
      rows: [number, string, string, string][],
    ) => {
      const [snapshot] = await tx
        .insert(catalogSnapshots)
        .values({
          source: "test",
          sourceUpdatedAt: new Date(),
          sha256: "x",
          status,
        })
        .returning();
      if (!snapshot) throw new Error("No snapshot");
      await tx.insert(cards).values(
        rows.map(([n, name, layout, commander]) => ({
          snapshotId: snapshot.id,
          oracleId: id(n),
          name,
          layout,
          manaValue: 0,
          typeLine: "",
          colors: [],
          colorIdentity: [],
          keywords: [],
          faces: [],
          legalities: { commander },
          gameChanger: false,
        })),
      );
    };
    await add("retired", [[1, "Old Card", "normal", "legal"]]);
    await add("published", [
      [2, "Fire // Ice", "split", "legal"],
      [3, "Fire", "normal", "not_legal"],
      [4, "Goblin", "token", "not_legal"],
      [5, "Twin", "normal", "not_legal"],
      [6, "Twin", "normal", "legal"],
      [7, "Day // Night", "transform", "legal"],
      [8, "Summon: Choco/Mog", "saga", "legal"],
    ]);
    found = await findCardsByName(tx as unknown as typeof db, [
      "old card",
      "FIRE/ICE",
      "Fire",
      "Goblin",
      "Twin",
      "day",
      "Missing",
      "Summon: Choco/Mog",
    ]);
    throw new Rollback();
  });
  await run.catch((error) => {
    if (!(error instanceof Rollback)) throw error;
  });
});

it("finds published cards by full or front name", () => {
  expect(found.get("fire // ice")?.oracleId).toBe(id(2));
  expect(found.get("day")?.oracleId).toBe(id(7));
  expect(found.get("summon: choco // mog")?.oracleId).toBe(id(8));
});
it("prefers an exact name over another card's front face", () => {
  expect(found.get("fire")?.oracleId).toBe(id(3));
});
it("prefers the Commander-legal card when names clash", () => {
  expect(found.get("twin")?.oracleId).toBe(id(6));
});
it("leaves out tokens, old catalogs and unknown names", () => {
  for (const name of ["goblin", "old card", "missing"])
    expect(found.has(name)).toBe(false);
});
