import type { CommanderDeck } from "./commander/types.ts";

/** Changes how many copies are in the main deck. The commanders are left alone. */
export function withCopies(
  deck: CommanderDeck,
  oracleId: string,
  change: (current: number) => number,
): CommanderDeck {
  const current =
    deck.cards.find((card) => card.oracleId === oracleId)?.quantity ?? 0;
  const quantity = Math.max(0, change(current));
  const others = deck.cards.filter((card) => card.oracleId !== oracleId);
  return {
    ...deck,
    cards: quantity > 0 ? [...others, { oracleId, quantity }] : others,
  };
}

/** Sets the commanders, taking them out of the main deck and forgetting colors chosen for old ones. */
export function withCommanders(
  deck: CommanderDeck,
  commanders: readonly string[],
): CommanderDeck {
  return {
    ...deck,
    commanders,
    cards: deck.cards.filter((card) => !commanders.includes(card.oracleId)),
    chosenColors: Object.fromEntries(
      Object.entries(deck.chosenColors ?? {}).filter(([id]) =>
        commanders.includes(id),
      ),
    ),
  };
}

/** Sets or removes the companion. It is outside the deck, so one copy leaves the main deck. */
export function withCompanion(
  deck: CommanderDeck,
  oracleId: string | undefined,
): CommanderDeck {
  const rest = oracleId
    ? withCopies(deck, oracleId, (copies) => copies - 1)
    : deck;
  return { ...rest, companion: oracleId };
}
