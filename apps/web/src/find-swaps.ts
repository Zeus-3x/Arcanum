import { type Swap, type SwapResult, suggestSwaps } from "@arcanum/core";
import {
  type Database,
  findCardsById,
  loadDeck,
  newestPrintings,
} from "@arcanum/db";
import { buildInput } from "./build-input.ts";
import { type CardView, cardView } from "./card-view.ts";

export type SwapView = Omit<Swap, "card"> & { card: CardView };
export type SwapsView =
  | { swaps: SwapView[] }
  /** Why there can be none. */
  | { message: string };

const MESSAGES: Record<Extract<SwapResult, { ok: false }>["reason"], string> = {
  not_in_deck: "This card is no longer in the deck.",
  locked: "This card is locked. Unlock it to replace it.",
  basic_land: "Basic lands have no replacements to suggest.",
};

export async function findSwaps(
  db: Database,
  ownerId: string,
  deckId: string,
  oracleId: string,
): Promise<SwapsView> {
  const deck = await loadDeck(db, ownerId, deckId);
  if (deck.content.commanders.length === 0)
    return { message: "Choose a commander first." };
  let result: SwapResult;
  try {
    result = suggestSwaps(await buildInput(db, ownerId, deck), oracleId);
  } catch (error) {
    if (error instanceof RangeError) return { message: error.message };
    throw error;
  }
  if (!result.ok) return { message: MESSAGES[result.reason] };
  const { swaps } = result;
  const cards = await findCardsById(
    db,
    swaps.map(({ card }) => card.oracleId),
  );
  const printings = await newestPrintings(db, [...cards.values()]);
  return {
    swaps: swaps.flatMap(({ card: { oracleId: id }, ...change }) => {
      const card = cards.get(id);
      return card
        ? [{ ...change, card: cardView(card, printings.get(id)) }]
        : [];
    }),
  };
}
