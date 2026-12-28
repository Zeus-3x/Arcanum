import { cheapestUsd, ownedCounts, searchCards } from "@arcanum/db";
import {
  PAGE_SIZE,
  parseCardSearch,
} from "../../../../src/card-search-params.ts";
import { cardView } from "../../../../src/card-view.ts";
import { forUser } from "../../../../src/deck-api.ts";

export async function GET(request: Request) {
  const parsed = parseCardSearch(new URL(request.url).searchParams);
  if (!parsed.ok)
    return Response.json({ errors: parsed.errors }, { status: 400 });
  return forUser("light", async (db, userId) => {
    try {
      const { total, cards } = await searchCards(db, {
        ...parsed.search,
        ownedBy: parsed.owned ? userId : undefined,
      });
      const ids = cards.map((card) => card.oracleId);
      const [owned, usd] = await Promise.all([
        ownedCounts(db, userId, ids),
        cheapestUsd(db, ids),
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
  });
}
