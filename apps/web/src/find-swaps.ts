import {
  type BuildInput,
  findWeakCards,
  type GuideOption,
  type GuideStep,
  guideBuild,
  type Package,
  type RulesCard,
  type Swap,
  type SwapResult,
  suggestPackages,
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

/** For a player who asks for a wider choice. */
const MANY_OPTIONS = 20;

export type GuideOptionView = Omit<GuideOption, "card"> & { card: CardView };
export type GuideView =
  | {
      steps: GuideStep[];
      current: string | null;
      options: GuideOptionView[];
      more: boolean;
    }
  | { message: string };

export type PackageView = Omit<Package, "cuts" | "adds"> & {
  /** Oracle IDs. The browser already has these cards. */
  cuts: (Omit<Package["cuts"][number], "card"> & { oracleId: string })[];
  adds: (Omit<Package["adds"][number], "card"> & { card: CardView })[];
};
export type PackagesView = { packages: PackageView[] } | { message: string };

/** Several changes at once for each thing a full deck lacks. */
export async function findPackages(
  db: Database,
  ownerId: string,
  deckId: string,
): Promise<PackagesView> {
  const input = await openDeck(db, ownerId, deckId);
  if ("message" in input) return input;
  const packages = suggestPackages(input);
  const views = await viewCards(
    db,
    packages.flatMap(({ adds }) => adds.map(({ card }) => card)),
  );
  return {
    packages: packages.flatMap(({ cuts, adds, ...rest }) => {
      const shown = adds.flatMap(({ card: { oracleId }, ...add }) => {
        const card = views.get(oracleId);
        return card ? [{ ...add, card }] : [];
      });
      // Without one of its cards, the deck would end up too small.
      return shown.length < adds.length
        ? []
        : [
            {
              ...rest,
              adds: shown,
              cuts: cuts.map(({ card: { oracleId }, ...cut }) => ({
                ...cut,
                oracleId,
              })),
            },
          ];
    }),
  };
}

/** What the deck needs next, with a few cards to choose from. */
export async function findGuide(
  db: Database,
  ownerId: string,
  deckId: string,
  wanted: { step?: string | undefined; skip: string[]; more?: boolean },
): Promise<GuideView> {
  const input = await openDeck(db, ownerId, deckId);
  if ("message" in input) return input;
  const { step, skip, more } = wanted;
  const guide = guideBuild(input, {
    ...(step && { step }),
    ...(more && { most: MANY_OPTIONS }),
    skip,
  });
  if (!guide.ok) return { message: guide.conflicts.map(explain).join(" ") };
  const { steps, current } = guide;
  const views = await viewCards(
    db,
    guide.options.map(({ card }) => card),
  );
  return {
    steps,
    current,
    more: guide.more,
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

export async function viewCards(
  db: Database,
  list: Pick<RulesCard, "oracleId">[],
) {
  const cards = await findCardsById(
    db,
    list.map(({ oracleId }) => oracleId),
  );
  const printings = await newestPrintings(db, [...cards.values()]);
  return new Map(
    [...cards].map(([id, card]) => [id, cardView(card, printings.get(id))]),
  );
}
