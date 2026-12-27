import type { Color, RulesCard } from "./types.ts";

export const COLORS: readonly Color[] = ["W", "U", "B", "R", "G"];

const BASIC_LAND_COLORS: Record<string, Color> = {
  Plains: "W",
  Island: "U",
  Swamp: "B",
  Mountain: "R",
  Forest: "G",
};

const words = (text: string) => text.split(/\s+/).filter(Boolean);

/** Outside the battlefield and stack, a card has only its front face. Split cards have both halves. */
export function deckFaces(card: RulesCard) {
  return card.layout === "split" ? card.faces : card.faces.slice(0, 1);
}

export function frontText(card: RulesCard): string {
  return card.faces[0]?.oracleText ?? "";
}

export function hasType(card: RulesCard, type: string): boolean {
  if (deckFaces(card).some((face) => words(face.typeLine).includes(type)))
    return true;
  // Grist, the Hunger Tide.
  return (
    type === "Creature" &&
    /isn't on the battlefield, it's a [^.]*\bcreature\b/.test(frontText(card))
  );
}

const PERMANENT_TYPES = [
  "Artifact",
  "Battle",
  "Creature",
  "Enchantment",
  "Land",
  "Planeswalker",
];
export const isPermanentCard = (card: RulesCard) =>
  PERMANENT_TYPES.some((type) => hasType(card, type));

/**
 * Keywords that are activated abilities (rules 702.6a, 702.29a and so on), followed by their cost. Some
 * cards name them first: "Murasame \u2014 Equip {5}".
 */
const ACTIVATED_KEYWORD =
  /(?:^|[,;\u2014] )(?:(?:fortify|(?:\w+ )?\w*cycling|crew|level up|(?:commander )?ninjutsu|transmute|aura swap|transfigure|reinforce|unearth|scavenge|outlast|embalm|eternalize|encore|reconfigure|saddle|station)(?=$| ?[\u2014{\dX])|(?:equip|craft with)\b(?! (?:abilit|costs?\b))(?=[^.]*[\u2014{\d]))/im;

/**
 * Whether the card itself has an activated ability. Abilities it gives to other things are in quotes or
 * reminder text and do not count. Undefined means the rules are not clear enough to say.
 */
export function hasActivatedAbility(card: RulesCard): boolean | undefined {
  let unclear = false;
  for (const face of deckFaces(card)) {
    // Basic land types come with a mana ability.
    const types = words(face.typeLine);
    if (
      types.includes("Land") &&
      types.some((type) => type in BASIC_LAND_COLORS)
    )
      return true;
    const lines = face.oracleText
      .replace(/\([^()]*\)/g, "")
      .replace(/"[^"]*"/g, "")
      .split("\n");
    for (const line of lines) {
      // Rule 702.178: these abilities exist only while you have max speed.
      if (/^Max speed \u2014/.test(line)) unclear ||= line.includes(":");
      else if (line.includes(":") || ACTIVATED_KEYWORD.test(line.trim()))
        return true;
    }
  }
  return unclear ? undefined : false;
}

export function hasCreatureType(card: RulesCard, type: string): boolean {
  return (
    hasType(card, type) ||
    card.keywords.includes("Changeling") ||
    // Mistform Ultimus. Cards that grant every type to something else do not match.
    /is every creature type \(even if this card isn't on the battlefield\)/.test(
      frontText(card),
    )
  );
}

/** Everything after the dash, for example ["Time", "Lord", "Doctor"]. */
export function subtypes(card: RulesCard): string[] {
  return words(card.faces[0]?.typeLine.split("—")[1] ?? "");
}

/**
 * The combined back of two meld cards, such as Brisela. It is never a card in a deck, though the
 * catalog marks it legal. The two real cards mention melding; the result does not.
 */
export const isMeldResult = (card: RulesCard) =>
  card.layout === "meld" && !/\bmelds?\b/i.test(frontText(card));

export const isBasicLand = (card: RulesCard) =>
  hasType(card, "Basic") && hasType(card, "Land");

/** Color identity plus the colors of any basic land types, on every face (rules 903.4 and 903.5d). */
export function identityOf(card: RulesCard): Set<Color> {
  const identity = new Set(
    COLORS.filter((color) => card.colorIdentity.includes(color)),
  );
  for (const face of card.faces) {
    const types = words(face.typeLine);
    if (!types.includes("Land")) continue;
    for (const type of types) {
      const color = BASIC_LAND_COLORS[type];
      if (color) identity.add(color);
    }
  }
  return identity;
}
