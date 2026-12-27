import { cardPrintings, ownedVersions, usdOf } from "@arcanum/db";
import { z } from "zod";
import { versionView } from "../../../../../src/card-view.ts";
import { getDb } from "../../../../../src/db.ts";
import { findUserId } from "../../../../../src/user.ts";

/** One version of a card to choose from. */
export type VersionChoice = ReturnType<typeof versionView> & {
  released: string;
  usd: number | null;
  owned: number;
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const id = z.guid().safeParse((await params).id);
  if (!id.success)
    return Response.json({ error: "Not a card ID" }, { status: 400 });
  try {
    const ownerId = await findUserId();
    const [printings, owned] = await Promise.all([
      cardPrintings(getDb(), id.data),
      ownerId
        ? ownedVersions(getDb(), ownerId, id.data)
        : new Map<string, number>(),
    ]);
    const versions = printings.map(
      (printing): VersionChoice => ({
        ...versionView(printing),
        released: printing.releasedAt,
        usd: usdOf(printing),
        owned: owned.get(printing.scryfallId) ?? 0,
      }),
    );
    return Response.json(
      { versions },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Printings failed", error);
    return Response.json(
      { error: "Versions are unavailable" },
      { status: 503 },
    );
  }
}
