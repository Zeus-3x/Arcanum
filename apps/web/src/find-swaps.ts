import {
  type BuildInput,
  findWeakCards,
  type GuideOption,
  type GuideStep,
  guideBuild,
  type RulesCard,
  type Swap,
  type SwapResult,
  suggestSwaps,
  type WeakCard,
} from "@arcanum/core";
import {
  type Database,
  findCardsById,
  loadDeck,
  newestPrintings,
} from "@arcanum/db";
import { buildInput } from "./build-input.ts";
import { type CardView, cardView } from "./card-view.ts";
import { explain } from "./explain.ts";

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
  const input = await openDeck(db, ownerId, deckId);
  if ("message" in input) return input;
  const result = suggestSwaps(input, oracleId);
  if (!result.ok) return { message: MESSAGES[result.reason] };
  const { swaps } = result;
  const views = await viewCards(
    db,
    swaps.map(({ card }) => card),
  );
  return {
    swaps: swaps.flatMap(({ card: { oracleId: id }, ...change }) => {
      const card = views.get(id);
      return card ? [{ ...change, card }] : [];
    }),
  };
}

export type WeakCardView = Pick<WeakCard, "reasons"> & {
  oracleId: string;
  better: Omit<WeakCard["better"], "card"> & { card: CardView };
};
export type WeakCardsView = { weak: WeakCardView[] } | { message: string };

/** The cards to replace first, each with a better one to try. */
export async function findWeak(
  db: Database,
  ownerId: string,
  deckId: string,
): Promise<WeakCardsView> {
  const input = await openDeck(db, ownerId, deckId);
  if ("message" in input) return input;
  const weak = findWeakCards(input);
  const views = await viewCards(
    db,
    weak.map(({ better }) => better.card),
  );
  return {
    weak: weak.flatMap(({ card: { oracleId }, reasons, better }) => {
      const card = views.get(better.card.oracleId);
      return card ? [{ oracleId, reasons, better: { ...better, card } }] : [];
    }),
  };
}

export type GuideOptionView = Omit<GuideOption, "card"> & { card: CardView };
export type GuideView =
  | { steps: GuideStep[]; current: string | null; options: GuideOptionView[] }
  | { message: string };

/** What the deck needs next, with a few cards to choose from. */
export async function findGuide(
  db: Database,
  ownerId: string,
  deckId: string,
  wanted: { step?: string | undefined; skip: string[] },
): Promise<GuideView> {
  const input = await openDeck(db, ownerId, deckId);
  if ("message" in input) return input;
  const { step, skip } = wanted;
  const guide = guideBuild(input, { ...(step && { step }), skip });
  if (!guide.ok) return { message: guide.conflicts.map(explain).join(" ") };
  const { steps, current } = guide;
  const views = await viewCards(
    db,
    guide.options.map(({ card }) => card),
  );
  return {
    steps,
    current,
    options: guide.options.flatMap(({ card: { oracleId }, ...option }) => {
      const card = views.get(oracleId);
      return card ? [{ ...option, card }] : [];
    }),
  };
}

/** What the builder needs to know about a deck, or why it cannot help yet. */
async function openDeck(
  db: Database,
  ownerId: string,
  deckId: string,
): Promise<BuildInput | { message: string }> {
  const deck = await loadDeck(db, ownerId, deckId);
  if (deck.content.commanders.length === 0)
    return { message: "Choose a commander first." };
  try {
    return await buildInput(db, ownerId, deck);
  } catch (error) {
    if (error instanceof RangeError) return { message: error.message };
    throw error;
  }
}

async function viewCards(db: Database, list: RulesCard[]) {
  const cards = await findCardsById(
    db,
    list.map(({ oracleId }) => oracleId),
  );
  const printings = await newestPrintings(db, [...cards.values()]);
  return new Map(
    [...cards].map(([id, card]) => [id, cardView(card, printings.get(id))]),
  );
}
