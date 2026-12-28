import { frontText, hasType, isMeldResult, subtypes } from "./card-facts.ts";
import type { RulesCard } from "./types.ts";

/** Whether a card can be a commander without help from a partner (rules 903.3 and 903.3a). */
export function canBeCommander(card: RulesCard): boolean {
  if (isMeldResult(card)) return false;
  if (/ can be your commander\./.test(frontText(card))) return true;
  if (!hasType(card, "Legendary")) return false;
  return (
    hasType(card, "Creature") ||
    hasType(card, "Vehicle") ||
    (hasType(card, "Spacecraft") && card.faces[0]?.power !== undefined)
  );
}

/** Matches an ability on its own line, with or without reminder text. */
function ability(card: RulesCard, pattern: string): string | undefined {
  const match = new RegExp(`^${pattern}(?: \\(.*)?$`, "m").exec(
    frontText(card),
  );
  return match ? (match[1] ?? match[0]) : undefined;
}

const isBackground = (card: RulesCard) =>
  hasType(card, "Legendary") &&
  hasType(card, "Enchantment") &&
  subtypes(card).includes("Background");
const isTheDoctor = (card: RulesCard) =>
  hasType(card, "Legendary") &&
  hasType(card, "Creature") &&
  subtypes(card).join(" ") === "Time Lord Doctor";
const frontName = (card: RulesCard) => card.name.split(" // ")[0];

function pairsInOrder(a: RulesCard, b: RulesCard): boolean {
  if (ability(a, "Choose a Background") && canBeCommander(a) && isBackground(b))
    return true;
  if (!canBeCommander(a) || !canBeCommander(b)) return false;
  if (ability(a, "Partner") && ability(b, "Partner")) return true;
  const group = ability(a, "Partner—([^(\\n]+?)");
  if (group && group === ability(b, "Partner—([^(\\n]+?)")) return true;
  const partnerName = "Partner with ([^(\\n]+?)";
  if (
    ability(a, partnerName) === frontName(b) &&
    ability(b, partnerName) === frontName(a)
  )
    return true;
  return ability(a, "Doctor's companion") !== undefined && isTheDoctor(b);
}

/** Whether two cards can lead a deck together (rule 702.124). */
export function canPair(a: RulesCard, b: RulesCard): boolean {
  return (
    a.oracleId !== b.oracleId && (pairsInOrder(a, b) || pairsInOrder(b, a))
  );
}

/** Every two of these cards that can lead a deck together. */
export function findPairs<T extends { card: RulesCard }>(
  cards: readonly T[],
): [T, T][] {
  // Comparing all cards would take a minute, and few have anything to do with pairs.
  const some = cards.filter(
    ({ card }) =>
      hasType(card, "Legendary") &&
      (isBackground(card) ||
        isTheDoctor(card) ||
        /^(?:Partner|Choose a Background|Doctor's companion)/m.test(
          frontText(card),
        )),
  );
  return some.flatMap((a, index) =>
    some
      .slice(index + 1)
      .filter((b) => canPair(a.card, b.card))
      .map((b): [T, T] => (canBeCommander(a.card) ? [a, b] : [b, a])),
  );
}
