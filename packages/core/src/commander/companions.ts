import {
  deckFaces,
  frontText,
  hasActivatedAbility,
  hasCreatureType,
  hasType,
  isPermanentCard,
} from "./card-facts.ts";
import { COMPANIONS, DECK_SIZE } from "./config.ts";
import type { RulesCard } from "./types.ts";

export interface CompanionResult {
  /** The condition as printed. */
  condition: string;
  /** Cards that break it, or "deck" when the deck as a whole does. */
  failing: RulesCard[] | "deck";
  /** Cards a person has to judge. */
  unclear: RulesCard[];
}

/** `true` fits, `false` does not, and undefined means we cannot tell. */
type CardRule = (card: RulesCard) => boolean | undefined;

const isLand = (card: RulesCard) => hasType(card, "Land");
const KAHEERA_TYPES = ["Cat", "Elemental", "Nightmare", "Dinosaur", "Beast"];
const CARD_TYPES = [
  "Artifact",
  "Battle",
  "Creature",
  "Enchantment",
  "Instant",
  "Kindred",
  "Planeswalker",
  "Sorcery",
];

/** Symbols on both halves of a split card count together (rule 709.4b). */
function hasRepeatedSymbol(card: RulesCard): boolean {
  const symbols = deckFaces(card).flatMap(
    (face) => face.manaCost.match(/\{[^}]+\}/g) ?? [],
  );
  return new Set(symbols).size < symbols.length;
}

const CARD_RULES: Record<string, CardRule> = {
  even_mana_values: (card) => card.manaValue % 2 === 0,
  odd_mana_values: (card) => isLand(card) || card.manaValue % 2 === 1,
  mana_value_3_or_more: (card) => isLand(card) || card.manaValue >= 3,
  permanents_mana_value_2_or_less: (card) =>
    !isPermanentCard(card) || card.manaValue <= 2,
  no_repeated_mana_symbols: (card) => !hasRepeatedSymbol(card),
  listed_creature_types: (card) =>
    !hasType(card, "Creature") ||
    KAHEERA_TYPES.some((type) => hasCreatureType(card, type)),
  permanents_have_activated_abilities: (card) =>
    !isPermanentCard(card) || hasActivatedAbility(card),
};

/** One type must be on every nonland card. If none is, the blame goes to cards without the most common one. */
function withoutSharedType(deck: RulesCard[]): RulesCard[] {
  const nonlands = deck.filter((card) => !isLand(card));
  const lacking = CARD_TYPES.map((type) =>
    nonlands.filter((card) => !hasType(card, type)),
  );
  return lacking.reduce((best, next) =>
    next.length < best.length ? next : best,
  );
}

/**
 * Checks a companion's condition against the starting deck, commanders included (rule 702.139b).
 * Returns nothing for a companion, or a wording, that we have not implemented.
 */
export function checkCompanionRule(
  companion: RulesCard,
  deck: RulesCard[],
  size: number,
): CompanionResult | undefined {
  const known = COMPANIONS.get(companion.oracleId);
  if (
    !known ||
    !frontText(companion).startsWith(`Companion — ${known.condition} (`)
  )
    return undefined;
  const { rule, condition } = known;
  const result = (
    failing: CompanionResult["failing"],
    unclear: RulesCard[] = [],
  ) => ({ condition, failing, unclear });
  // Only possible with a commander that removes the maximum deck size.
  if (rule === "twenty_extra_cards")
    return result(size >= DECK_SIZE + 20 ? [] : "deck");
  if (rule === "shared_card_type") return result(withoutSharedType(deck));
  const fits = CARD_RULES[rule];
  if (!fits) return undefined;
  return result(
    deck.filter((card) => fits(card) === false),
    deck.filter((card) => fits(card) === undefined),
  );
}
