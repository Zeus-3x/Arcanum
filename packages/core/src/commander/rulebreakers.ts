import {
  frontText,
  hasCreatureType,
  hasType,
  isBasicLand,
} from "./card-facts.ts";
import { RULEBREAKER_TEXTS } from "./config.ts";
import type { RulesCard } from "./types.ts";

export interface Rulebreaker {
  /** Cards allowed whatever their color identity. */
  allows?: (card: RulesCard) => boolean;
  /** Cards that may share one extra color, the same for the whole deck. */
  allowsOneExtraColor?: (card: RulesCard) => boolean;
  noMaximumSize?: boolean;
}

const orBasic = (rule: (card: RulesCard) => boolean) => (card: RulesCard) =>
  isBasicLand(card) || rule(card);

/** Keyed by name for readability; matched by Oracle ID and exact text below. */
const RULES: Record<string, Rulebreaker> = {
  "Grizzlegom, Hurloon Hero": { allows: (card) => hasType(card, "Land") },
  "Maular, the Next Evolution": {
    allows: orBasic((card) => hasType(card, "Creature") && card.manaValue >= 7),
  },
  "Seluma, Light of Aysen": {
    allows: orBasic((card) => hasCreatureType(card, "Angel")),
  },
  "The Everforger": {
    allows: orBasic(
      (card) =>
        (hasType(card, "Artifact") && hasType(card, "Creature")) ||
        hasType(card, "Equipment"),
    ),
  },
  "The Unluckiest Planeswalker": {
    allows: orBasic((card) => hasType(card, "Aura")),
  },
  "Tolabow, Loch Rascal": {
    allows: isBasicLand,
    allowsOneExtraColor: (card) =>
      hasType(card, "Instant") || hasType(card, "Sorcery"),
  },
  "Valko Indorian": {
    allows: orBasic((card) => hasCreatureType(card, "Phyrexian")),
  },
  "Whtz, the Bibliophile": { noMaximumSize: true },
};

/** Returns "unsupported" for a Rulebreaker that is new, or whose text has changed since we implemented it. */
export function rulebreakerOf(
  card: RulesCard,
): Rulebreaker | "unsupported" | undefined {
  const text = frontText(card)
    .split("\n")
    .find((line) => line.startsWith("Rulebreaker"));
  if (!text) return undefined;
  if (RULEBREAKER_TEXTS.get(card.oracleId) !== text) return "unsupported";
  return RULES[card.name] ?? "unsupported";
}
