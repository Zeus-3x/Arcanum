import { rolesOf } from "../analysis/card-roles.ts";
import { supportsPayoff } from "../analysis/problems.ts";
import { hasCreatureType, hasType } from "../commander/card-facts.ts";
import type { RulesCard } from "../commander/types.ts";
import { withCopies } from "../edit-deck.ts";
import {
  type BuildInput,
  countErrors,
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
  /** Nothing is wrong with it, but another card scores much better. */
  | { kind: "outclassed" };

export interface WeakCard {
  card: RulesCard;
  reasons: WeakReason[];
  /** What would help the deck most in its place. It may do a different job. */
  better: { card: RulesCard; owned: boolean; usd: number | null };
}

const MOST_LISTED = 8;
/** How much better the other card must score. Below this, the choice is a matter of taste. */
const CLEAR_GAIN = 1.5;
/** Enough options to give every listed card its own, even if a few break a rule. */
const SHORTLIST = MOST_LISTED * 3;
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
 * The cards that hold the deck back most, weakest first. Locked and preferred cards are the player's
 * choice, so they are never listed. Lands are left out, as they are not chosen by score alone.
 */
export function findWeakCards(input: BuildInput): WeakCard[] {
  const { deck, constraints, supply } = input;
  const { cards, tagsOf } = indexCards(input);
  const wanted = new Set(
    constraints
      .filter(({ kind }) => kind === "require" || kind === "prefer")
      .map(({ oracleId }) => oracleId),
  );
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
  // Cards the builder may not use at all are missing here. They are a matter for the deck check.
  const [olds, news] = [true, false].map((old) =>
    bench.spells.filter(
      ({ id }) => inDeck.has(id) === old && (old || bench.fitsBracket(id)),
    ),
  ) as [Spell[], Spell[]];

  const found = olds.flatMap((old) => {
    const { card, id: oracleId } = old;
    const extraProtection =
      protects(tagsOf.get(oracleId) ?? []) &&
      !bench.goals.some(({ label }) => label === "protection");
    if (extraProtection && protection <= SOME_PROTECTION) return [];
    const needs = bench.needs(old.fits);
    const score = (spell: Spell) =>
      bench.scoreNow(spell, needs, bench.expensive);
    const works = supportsPayoff(
      card,
      tagsOf.get(oracleId) ?? [],
      deck.theme,
      list,
    );
    const lacking = missingType(old.lacks, list);
    const own =
      score(old) +
      old.priceCost +
      (lacking ? 0 : old.lacksCost) +
      (works ? old.strayCost : 0);
    // Replacing the card frees up what it cost.
    const money = Math.max(0, bench.money) + bench.cents(oracleId);
    const options = news
      .filter(({ id }) => bench.cents(id) <= money)
      .map((spell) => ({ card: spell.card, score: score(spell) }))
      .filter((option) => option.score - own >= CLEAR_GAIN)
      .sort((a, b) => b.score - a.score)
      .slice(0, SHORTLIST);
    if (options.length === 0) return [];

    const reasons: WeakReason[] = [];
    if (lacking) reasons.push({ kind: "lacks", ...lacking });
    if (old.strayCost > 0 && !works) reasons.push({ kind: "stray" });
    if (extraProtection)
      reasons.push({
        kind: "enough",
        goal: "protection",
        count: protection,
        aim: SOME_PROTECTION,
      });
    else if (old.fits.length === 0 && old.shared.length === 0)
      reasons.push({ kind: "no_job" });
    if (old.fits.every((index) => (needs[index] ?? 0) <= 0))
      for (const index of old.fits) {
        const entry = bench.goals[index];
        if (entry)
          reasons.push({
            kind: "enough",
            goal: entry.label,
            count: bench.counts[index] ?? 0,
            aim: entry.goal.aim,
          });
      }
    if (bench.expensive && card.manaValue >= COSTLY)
      reasons.push({ kind: "costly", manaValue: card.manaValue });
    if (reasons.length === 0) reasons.push({ kind: "outclassed" });
    return [{ card, own, options, reasons }];
  });

  const errors = countErrors(deck, cards);
  const offered = new Set<string>();
  return found
    .sort(
      (a, b) =>
        (b.options[0]?.score ?? 0) -
        b.own -
        ((a.options[0]?.score ?? 0) - a.own),
    )
    .slice(0, MOST_LISTED)
    .flatMap(({ card, options, reasons }) => {
      const without = withCopies(deck, card.oracleId, () => 0);
      const better = options.find(
        (option) =>
          !offered.has(option.card.oracleId) &&
          countErrors(
            withCopies(without, option.card.oracleId, (n) => n + 1),
            cards,
          ) <= errors,
      )?.card;
      if (!better) return [];
      const id = better.oracleId;
      offered.add(id);
      return [
        {
          card,
          reasons,
          better: {
            card: better,
            owned: (supply.owned?.get(id) ?? 0) > 0,
            usd: supply.usd.get(id) ?? null,
          },
        },
      ];
    });
}
