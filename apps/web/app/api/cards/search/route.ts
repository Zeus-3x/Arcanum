import { cheapestUsd, ownedCounts, searchCards } from "@arcanum/db";
import {
  PAGE_SIZE,
  parseCardSearch,
} from "../../../../src/card-search-params.ts";
import { cardView } from "../../../../src/card-view.ts";
import { getDb } from "../../../../src/db.ts";
import { findUserId } from "../../../../src/user.ts";

export async function GET(request: Request) {
  const parsed = parseCardSearch(new URL(request.url).searchParams);
  if (!parsed.ok)
    return Response.json({ errors: parsed.errors }, { status: 400 });
  try {
    const ownerId = await findUserId();
    if (parsed.owned && !ownerId)
      return Response.json(
        { errors: { owned: "Sign in to search your collection" } },
        { status: 401 },
      );
    const { total, cards } = await searchCards(getDb(), {
      ...parsed.search,
      ownedBy: parsed.owned ? ownerId : undefined,
    });
    const ids = cards.map((card) => card.oracleId);
    const [owned, usd] = await Promise.all([
      ownerId ? ownedCounts(getDb(), ownerId, ids) : new Map<string, number>(),
      cheapestUsd(getDb(), ids),
    ]);
    return Response.json(
      {
        total,
        page: parsed.page,
        pageSize: PAGE_SIZE,
        cards: cards.map((card) => ({
          ...cardView(card, card.printing),
          owned: owned.get(card.oracleId) ?? 0,
          usd: usd.get(card.oracleId) ?? null,
        })),
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Card search failed", error);
    return Response.json(
      { errors: { search: "Search is unavailable" } },
      { status: 503 },
    );
  }
}
