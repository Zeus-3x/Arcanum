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
function deckFaces(card: RulesCard) {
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
