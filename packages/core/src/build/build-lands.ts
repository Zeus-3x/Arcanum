import { canSearchFor, landColors } from "../analysis/land-colors.ts";
import { COLORS, deckFaces, isBasicLand } from "../commander/card-facts.ts";
import type { Color, RulesCard } from "../commander/types.ts";

/** The most lands with several colors to add, by how many colors the deck has. */
const MOST_DUALS = [0, 0, 14, 21, 25, 27];
/** A commander is cast again and again, so its colors matter more. */
const COMMANDER_WEIGHT = 3;
const ENTERS_TAPPED =
  /enters(?: the battlefield)? tapped|onto the battlefield tapped/i;
/** Lands that find a basic only by destroying something, or make colors only once. */
const UNRELIABLE = /destroy target|turned face up/i;
const TAPPED_CHOICE = /unless|if you don't|you may/i;

/** How much of the deck's colored mana each color is, from 0 to 1. */
export function colorShares(
  spells: readonly { card: RulesCard; quantity: number }[],
  commanders: readonly RulesCard[],
  identity: readonly Color[],
): Map<Color, number> {
  const pips = new Map<Color, number>(identity.map((color) => [color, 1]));
  const add = (card: RulesCard, times: number) => {
    for (const face of deckFaces(card))
      for (const [symbol] of face.manaCost.matchAll(/[WUBRG]/g)) {
        const color = symbol as Color;
        const now = pips.get(color);
        if (now !== undefined) pips.set(color, now + times);
      }
  };
  for (const { card, quantity } of spells) add(card, quantity);
  for (const card of commanders) add(card, COMMANDER_WEIGHT);
  const total = [...pips.values()].reduce((sum, n) => sum + n, 0);
  return new Map([...pips].map(([color, n]) => [color, n / total]));
}

/** The basic land for each color, or Wastes for a deck without colors. */
export function basicsFor(
  lands: readonly RulesCard[],
  identity: readonly Color[],
): { card: RulesCard; color: Color | "C" }[] {
  const names: Record<Color | "C", string> = {
    W: "Plains",
    U: "Island",
    B: "Swamp",
    R: "Mountain",
    G: "Forest",
    C: "Wastes",
  };
  return (identity.length > 0 ? identity : (["C"] as const)).flatMap(
    (color) => {
      const card = lands.find(
        (land) => isBasicLand(land) && land.name === names[color],
      );
      return card ? [{ card, color }] : [];
    },
  );
}

/** Colors a land can give this deck, counting basic lands it can fetch. */
export function colorsGiven(
  land: RulesCard,
  identity: readonly Color[],
  basics: readonly { card: RulesCard; color: Color | "C" }[],
): Color[] {
  const { always } = landColors(land, identity);
  return COLORS.filter(
    (color) =>
      identity.includes(color) &&
      (always.has(color) ||
        basics.some(
          (basic) => basic.color === color && canSearchFor(land, basic.card),
        )),
  );
}

/** How well a land with several colors fits, or nothing if it only makes one. */
export function dualValue(
  land: RulesCard,
  colors: readonly Color[],
  shares: ReadonlyMap<Color, number>,
): number | undefined {
  if (colors.length < 2) return undefined;
  const text = land.faces.map((face) => face.oracleText).join("\n");
  if (UNRELIABLE.test(text)) return undefined;
  const slow = ENTERS_TAPPED.test(text)
    ? TAPPED_CHOICE.test(text)
      ? 0.25
      : 0.7
    : 0;
  const wanted = colors.reduce(
    (sum, color) => sum + (shares.get(color) ?? 0),
    0,
  );
  // Filter lands cost mana to use, and lands that use themselves up do not last.
  const awkward =
    /\{\d\}, \{T\}[^:]*: Add|remove [^.:]*counter[^.:]*: Add|pay [^.:]*: Add|sacrifice [^.:]*: Add/i.test(
      text,
    )
      ? 0.8
      : 0;
  return 1.2 * wanted + 0.2 * colors.length - slow - awkward;
}

export const mostDuals = (identity: readonly Color[]) =>
  MOST_DUALS[identity.length] ?? 0;

/** Splits basic lands so each color's share of lands follows its share of the costs. */
export function splitBasics(
  count: number,
  basics: readonly { card: RulesCard; color: Color | "C" }[],
  shares: ReadonlyMap<Color, number>,
  sources: ReadonlyMap<Color, number>,
): { oracleId: string; quantity: number }[] {
  const given = basics.map(({ card, color }) => ({
    oracleId: card.oracleId,
    // The square root helps the smaller colors, which still need enough lands to cast anything.
    share: color === "C" ? 1 : Math.sqrt(shares.get(color) ?? 0),
    sources: color === "C" ? 0 : (sources.get(color) ?? 0),
    quantity: 0,
  }));
  // One of each first, for cards that search for them.
  const each = count >= given.length ? 1 : 0;
  for (const basic of given) basic.quantity = each;
  for (let n = each * given.length; n < count; n++) {
    let best = given[0];
    for (const next of given)
      if (
        best &&
        next.share / (next.sources + next.quantity + 1) >
          best.share / (best.sources + best.quantity + 1)
      )
        best = next;
    if (best) best.quantity++;
  }
  return given
    .filter(({ quantity }) => quantity > 0)
    .map(({ oracleId, quantity }) => ({ oracleId, quantity }));
}
