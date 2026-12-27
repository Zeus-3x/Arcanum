import { rolesOf } from "../analysis/card-roles.ts";
import { barsTwoCardCombos } from "../analysis/combos.ts";
import { supportsPayoff } from "../analysis/problems.ts";
import { hasCreatureType, hasType } from "../commander/card-facts.ts";
import type { RulesCard } from "../commander/types.ts";
import { completeCombos } from "./plan-combo.ts";
import {
  type BuildInput,
  indexCards,
  openWorkbench,
  type Spell,
} from "./workbench.ts";

/** Why a card is among the weakest. */
export type WeakReason =
  /** It needs cards of a type, such as Equipment or Wizard, and the deck has few. */
  | { kind: "lacks"; type: string; count: number }
  /** It rewards a plan that this deck does not follow. */
  | { kind: "stray" }
  /** It fills no goal and has no link to a commander. */
  | { kind: "no_job" }
  /** The deck has enough cards for this goal without it. */
  | { kind: "enough"; goal: string; count: number; aim: number }
  /** The deck's cards already cost a lot. */
  | { kind: "costly"; manaValue: number }
  /** A land that makes none of the deck's colors and does nothing else. */
  | { kind: "no_colors" }
  /** A land that always enters tapped, or nearly so. */
  | { kind: "tapped" }
  /** A land whose mana costs something extra or depends on something else. */
  | { kind: "land_cost" }
  /** Nothing is wrong with it, but another card scores much better. */
  | { kind: "outclassed" };

const COSTLY = 5;
/**
 * Three in four official decks play at most this many cards that protect others. The builder has no goal
 * for them outside Voltron, but that does not make the first few a waste.
 */
const SOME_PROTECTION = 4;

/** With this many cards of a type, a card that needs them has something to work with. */
const ENOUGH_OF_TYPE = 4;
const CARD_TYPES =
  /^synergy-(artifact|enchantment|planeswalker|equipment|aura|vehicle|saga|shrine)$|^typal-(?!creature$|non-)([a-z]+)$/;

/**
 * The type a card needs, if every need is a type that can be counted and the deck has few of them. Other
 * needs, such as flying or tapped creatures, are too vague to advise a cut.
 */
function missingType(
  needs: readonly string[],
  list: readonly { card: RulesCard }[],
) {
  const missing = needs.map((tag) => {
    const [, cardType, creatureType] = CARD_TYPES.exec(tag) ?? [];
    const word = cardType ?? creatureType;
    if (!word) return undefined;
    const type = `${word[0]?.toUpperCase()}${word.slice(1)}`;
    const count = list.filter(({ card }) =>
      creatureType ? hasCreatureType(card, type) : hasType(card, type),
    ).length;
    return count < ENOUGH_OF_TYPE ? { type, count } : undefined;
  });
  return missing.every(Boolean) ? missing[0] : undefined;
}

/**
 * Scores the cards of a deck beside the ones that could replace them. Locked and preferred cards are the
 * player's choice, so they are never up for replacement.
 */
export function judgeCards(input: BuildInput) {
  const { deck, constraints } = input;
  const { cards, tagsOf } = indexCards(input);
  const wanted = new Set(
    constraints
      .filter(({ kind }) => kind === "require" || kind === "prefer")
      .map(({ oracleId }) => oracleId),
  );
  const { bracket, noCombos } = input.limits;
  // A piece may look weak alone.
  if (!barsTwoCardCombos(bracket) && !noCombos)
    for (const { cards } of completeCombos(
      input.combos ?? [],
      new Set([...deck.commanders, ...deck.cards.map((c) => c.oracleId)]),
    ))
      for (const id of cards) wanted.add(id);
  const inDeck = new Set(
    deck.cards
      // Several copies are allowed only for cards made to be played in numbers.
      .filter((c) => c.quantity === 1 && !wanted.has(c.oracleId))
      .map((c) => c.oracleId),
  );
  const list = [
    ...deck.commanders,
    ...deck.cards.map((c) => c.oracleId),
  ].flatMap((id) => {
    const card = cards.get(id);
    return card ? [{ card, tags: tagsOf.get(id) ?? [] }] : [];
  });
  const protects = (tags: readonly string[]) =>
    rolesOf(tags).includes("protection");
  const protection = list.filter(({ tags }) => protects(tags)).length;
  const bench = openWorkbench(
    input,
    new Map(deck.cards.map((c) => [c.oracleId, c.quantity])),
    inDeck,
  );
  const extraProtection = ({ id }: Spell) =>
    protects(tagsOf.get(id) ?? []) &&
    !bench.goals.some(({ label }) => label === "protection");
  const works = ({ card, id }: Spell) =>
    supportsPayoff(card, tagsOf.get(id) ?? [], deck.theme, list);

  return {
    bench,
    /** Cards that may be replaced. The replacements may include lands, but these are never lands. */
    inDeck,
    // Cards the builder may not use at all are missing here. They are a matter for the deck check.
    olds: bench.spells.filter(
      (spell) =>
        inDeck.has(spell.id) &&
        !(extraProtection(spell) && protection <= SOME_PROTECTION),
    ),
    news: bench.spells.filter(
      ({ id }) => !inDeck.has(id) && bench.fitsBracket(id),
    ),
    /** What a card of the deck is worth to it. `needs` must be without the card. */
    worth: (old: Spell, needs: readonly number[]) =>
      bench.scoreNow(old, needs, bench.expensive) +
      old.priceCost +
      (missingType(old.lacks, list) ? 0 : old.lacksCost) +
      (works(old) ? old.strayCost : 0),
    /** What speaks against a card of the deck, if anything does. */
    faults: (old: Spell, needs: readonly number[]): WeakReason[] => {
      const { card, fits } = old;
      const lacking = missingType(old.lacks, list);
      return [
        ...(lacking ? [{ kind: "lacks" as const, ...lacking }] : []),
        ...(old.strayCost > 0 && !works(old)
          ? [{ kind: "stray" as const }]
          : []),
        ...(extraProtection(old)
          ? [
              {
                kind: "enough" as const,
                goal: "protection",
                count: protection,
                aim: SOME_PROTECTION,
              },
            ]
          : fits.length === 0 && old.shared.length === 0
            ? [{ kind: "no_job" as const }]
            : []),
        ...(fits.every((index) => (needs[index] ?? 0) <= 0)
          ? fits.flatMap((index) => {
              const entry = bench.goals[index];
              return entry
                ? [
                    {
                      kind: "enough" as const,
                      goal: entry.label,
                      count: bench.counts[index] ?? 0,
                      aim: entry.goal.aim,
                    },
                  ]
                : [];
            })
          : []),
        ...(bench.expensive && card.manaValue >= COSTLY
          ? [{ kind: "costly" as const, manaValue: card.manaValue }]
          : []),
      ];
    },
  };
}
