import { searchCards } from "@arcanum/db";
import {
  PAGE_SIZE,
  parseCardSearch,
} from "../../../../src/card-search-params.ts";
import { cardView } from "../../../../src/card-view.ts";
import { getDb } from "../../../../src/db.ts";

export async function GET(request: Request) {
  const parsed = parseCardSearch(new URL(request.url).searchParams);
  if (!parsed.ok)
    return Response.json({ errors: parsed.errors }, { status: 400 });
  try {
    const { total, cards } = await searchCards(getDb(), parsed.search);
    return Response.json({
      total,
      page: parsed.page,
      pageSize: PAGE_SIZE,
      cards: cards.map((card) => cardView(card, card.printing)),
    });
  } catch (error) {
    console.error("Card search failed", error);
    return Response.json(
      { errors: { search: "Search is unavailable" } },
      { status: 503 },
    );
  }
}
