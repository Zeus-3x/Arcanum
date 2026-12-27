import { createHash } from "node:crypto";
import type { Database } from "./index.ts";
import { cards, catalogSnapshots, printings } from "./schema.ts";

/** A stable ID for a test card's name. */
function testId(name: string): string {
  const hex = createHash("sha256").update(name).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export interface TestCard {
  name: string;
  typeLine?: string;
  oracleText?: string;
  colors?: string[];
  layout?: string;
  legality?: string;
  manaValue?: number;
  manaCost?: string;
  usd?: string;
  releasedAt?: string;
  keywords?: string[];
}

/** Adds a catalog snapshot. Each card gets one printing. Find IDs with cardId and printingId. */
export async function addTestCatalog(
  db: Database,
  list: TestCard[],
  status: "published" | "retired" = "published",
) {
  const [snapshot] = await db
    .insert(catalogSnapshots)
    .values({
      source: "test",
      sourceUpdatedAt: new Date(),
      sha256: "test",
      status,
    })
    .returning();
  if (!snapshot) throw new Error("No snapshot");
  const snapshotId = snapshot.id;
  await db.insert(cards).values(
    list.map(
      ({
        name,
        typeLine = "Artifact",
        oracleText = "",
        colors = [],
        layout = "normal",
        legality = "legal",
        manaValue = 1,
        manaCost = "",
        releasedAt = "2026-01-01",
        keywords = [],
      }) => ({
        snapshotId,
        oracleId: testId(`${name}|${legality}|${layout}`),
        name,
        layout,
        manaValue,
        typeLine,
        colors,
        colorIdentity: colors,
        keywords,
        faces: [{ name, manaCost, typeLine, oracleText }],
        legalities: { commander: legality },
        gameChanger: false,
        releasedAt,
      }),
    ),
  );
  await db.insert(printings).values(
    list.map(
      ({
        name,
        layout = "normal",
        legality = "legal",
        releasedAt = "2026-01-01",
        usd,
      }) => ({
        snapshotId,
        scryfallId: testId(`${name}|${legality}|${layout} printing`),
        oracleId: testId(`${name}|${legality}|${layout}`),
        setCode: "tst",
        setName: "Test",
        collectorNumber: `${name}|${legality}|${layout}`,
        language: "en",
        rarity: "common",
        releasedAt,
        finishes: [],
        games: ["paper"],
        images: [],
        prices: usd ? { usd } : {},
      }),
    ),
  );
}
export const cardId = (name: string, legality = "legal", layout = "normal") =>
  testId(`${name}|${legality}|${layout}`);
export const printingId = (name: string) =>
  testId(`${name}|legal|normal printing`);
