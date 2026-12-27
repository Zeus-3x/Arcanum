import { searchCards } from "@arcanum/db";
import {
  PAGE_SIZE,
  parseCardSearch,
} from "../../../../src/card-search-params.ts";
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
      cards: cards.map(
        ({
          oracleId,
          name,
          manaValue,
          typeLine,
          colors,
          colorIdentity,
          faces,
          legalities,
          gameChanger,
          printing,
        }) => ({
          oracleId,
          name,
          manaValue,
          typeLine,
          colors,
          colorIdentity,
          faces,
          commanderLegality: legalities.commander ?? "not_legal",
          gameChanger,
          printing: printing && {
            scryfallId: printing.scryfallId,
            setCode: printing.setCode,
            collectorNumber: printing.collectorNumber,
            /** One per printed side. */
            images: printing.images.map(({ small, normal }) => ({
              small,
              normal,
            })),
          },
        }),
      ),
    });
  } catch (error) {
    console.error("Card search failed", error);
    return Response.json(
      { errors: { search: "Search is unavailable" } },
      { status: 503 },
    );
  }
}
