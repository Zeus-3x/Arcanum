import { canSearchFor, landColors } from "../analysis/land-colors.ts";
import { COLORS, deckFaces, isBasicLand } from "../commander/card-facts.ts";
import type { Color, RulesCard } from "../commander/types.ts";

/** The most lands with several colors to add, by how many colors the deck has. */
const MOST_DUALS = [0, 0, 14, 21, 25, 27];
/** A commander is cast again and again, so its colors matter more. */
const COMMANDER_WEIGHT = 3;
const ENTERS_TAPPED =
  /enters(?: the battlefield)? tapped|onto the battlefield tapped/i;
/** Lands that find a basic only by destroying something, make colors only once, or work only after a draft. */
const UNRELIABLE = /destroy target|turned face up|as you draft/i;
/** Ways to enter untapped that most decks manage: other lands, a little life, or more than one opponent. */
const OFTEN_UNTAPPED =
  /(?:unless|reveal|if you control) [^.]*\b(?:lands|opponents|Plains|Island|Swamp|Mountain|Forest)\b|pay \d+ life\. If you don't/i;
const AWKWARD = [
  // Filter lands cost mana to use, and lands that use themselves up do not last.
  /\{\d\}, \{T\}[^:]*: (?:Add|Choose)/i,
  /(?:remove [^.:]*counters?|pay|sacrifice|tap an untapped)\b[^.:]*: Add/i,
  /\{[3-9]\}[^:]*, sacrifice this land: Search/i,
  // Lands that stay only while something else does, leave, or do not untap.
  /if you control no [^.]*, sacrifice this land/i,
  /return this land to its owner's hand|gains control of this land/i,
  /this land doesn't untap/i,
  /sacrifice two untapped lands/i,
  // Lands have no color, so this needs a colored permanent first.
  /color of a permanent you control/i,
  /deals [2-9] damage to you/i,
];
/** Rupture Spire and the Lairs cost most of a turn. Bounce lands do too, but they make two mana. */
const COSTS_A_TURN = /sacrifice it unless you/i;
const FROM_OPPONENTS = /land an opponent controls could produce/i;
const textOf = (land: RulesCard) =>
  land.faces.map((face) => face.oracleText).join("\n");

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

/**
 * Colors to expect from a land in this deck. A land that chooses one color as it enters gives only the one the
 * deck needs most. With several opponents, Exotic Orchard nearly always makes what the deck needs.
 */
export function colorsExpected(
  land: RulesCard,
  identity: readonly Color[],
  basics: readonly { card: RulesCard; color: Color | "C" }[],
  shares: ReadonlyMap<Color, number>,
): Color[] {
  const text = textOf(land);
  if (FROM_OPPONENTS.test(text)) return [...identity];
  const colors = colorsGiven(land, identity, basics);
  if (!/mana of the chosen color/i.test(text)) return colors;
  const printed = colors.filter((color) => text.includes(`Add {${color}}`));
  const [chosen] = colors
    .filter((color) => !printed.includes(color))
    .sort((a, b) => (shares.get(b) ?? 0) - (shares.get(a) ?? 0));
  return colors.filter((color) => printed.includes(color) || color === chosen);
}

const LAND_TYPES = ["Desert", "Gate", "Town", "Cave", "Locus"];

/** Kinds of land a commander names, such as Deserts for Yuma. */
export function landTypesWanted(commanders: readonly RulesCard[]): string[] {
  // The name of an ability can hold any word: "Throw Wide the Gates".
  const text = commanders
    .map(textOf)
    .join("\n")
    .replace(/^[^\n\u2014]* \u2014 /gm, "");
  return LAND_TYPES.filter((type) => new RegExp(`\\b${type}s?\\b`).test(text));
}

/** What holds a land back, from its rules text. */
export function landDrawbacks(land: RulesCard) {
  const text = textOf(land);
  return {
    slow: ENTERS_TAPPED.test(text)
      ? OFTEN_UNTAPPED.test(text)
        ? ("sometimes" as const)
        : ("always" as const)
      : undefined,
    awkward: AWKWARD.some((pattern) => pattern.test(text)),
    costsTurn: COSTS_A_TURN.test(text),
    unreliable: UNRELIABLE.test(text),
  };
}

/** How much a land helps cast the deck's cards. */
export function manaValueOf(
  land: RulesCard,
  colors: readonly Color[],
  shares: ReadonlyMap<Color, number>,
): number {
  const { slow, awkward, costsTurn } = landDrawbacks(land);
  const useful = colors.reduce(
    (sum, color) => sum + (shares.get(color) ?? 0),
    0,
  );
  return (
    1.2 * useful +
    0.2 * colors.length -
    (slow === "always" ? 0.7 : slow ? 0.25 : 0) -
    (awkward ? 0.8 : 0) -
    (costsTurn ? 0.5 : 0) -
    (FROM_OPPONENTS.test(textOf(land)) ? 0.2 : 0)
  );
}

/**
 * How well a land with several colors fits, or nothing if it only makes one. A land the commander wants may
 * make just one.
 */
export function dualValue(
  land: RulesCard,
  colors: readonly Color[],
  shares: ReadonlyMap<Color, number>,
  wanted = false,
): number | undefined {
  if (colors.length < (wanted ? 1 : 2) || landDrawbacks(land).unreliable)
    return undefined;
  return (wanted ? 1.6 : 0) + manaValueOf(land, colors, shares);
}

/** Lines that only say how a land makes mana or what that costs. Gaining 1 life is too little to matter. */
const ONLY_MANA =
  /^\{T\}[^:]*: Add|^[^:]*\{T\}[^:]*: (?:Add|Choose a color)|\benters(?: the battlefield)? tapped|^When this land enters, (?:sacrifice it unless|you gain 1 life)|sacrifice this land\.$|doesn't untap|^As [^,]* enters, choose a color|^At the beginning of your upkeep, you may exile/i;
/** Two mana or more at once, a bonus for the mana, or finding other lands. */
const EXTRA =
  /Add \{\w\}\{\w\}|for each|mana is spent|spend this mana to|search your library/i;

/** Whether a land does more than make mana, such as Bojuka Bog. */
export function doesMore(land: RulesCard): boolean {
  if (land.faces.length > 1) return true;
  const text = textOf(land).replace(/\([^()]*\)/g, "");
  return (
    EXTRA.test(text) ||
    text
      .split("\n")
      .some((line) => line.trim() !== "" && !ONLY_MANA.test(line.trim()))
  );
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
