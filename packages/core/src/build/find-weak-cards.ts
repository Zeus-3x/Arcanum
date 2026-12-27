import { landColors } from "../analysis/land-colors.ts";
import { hasType, isBasicLand } from "../commander/card-facts.ts";
import type { RulesCard } from "../commander/types.ts";
import { withCopies } from "../edit-deck.ts";
import {
  colorShares,
  colorsExpected,
  doesMore,
  landDrawbacks,
  manaValueOf,
} from "./build-lands.ts";
import { judgeCards, type WeakReason } from "./judge-cards.ts";
import {
  type BuildInput,
  countErrors,
  indexCards,
  type openWorkbench,
} from "./workbench.ts";

export interface WeakCard {
  card: RulesCard;
  reasons: WeakReason[];
  /** What would help the deck most in its place. It may do a different job. */
  better: { card: RulesCard; owned: boolean; usd: number | null };
}

const MOST_LISTED = 8;
/** How much better the other card must score. Below this, the choice is a matter of taste. */
const CLEAR_GAIN = 1.5;
const MOST_LANDS = 4;
/** About the difference between a land that enters tapped and one that does not. */
const CLEAR_LAND_GAIN = 0.6;
/** Enough options to give every listed card its own, even if a few break a rule. */
const SHORTLIST = MOST_LISTED * 3;
/**
 * The cards that hold the deck back most, weakest first. Locked and preferred cards are the player's
 * choice, so they are never listed. Lands come last, as they are judged only by their mana.
 */
export function findWeakCards(input: BuildInput): WeakCard[] {
  const { deck, supply } = input;
  const { cards } = indexCards(input);
  const { bench, inDeck, olds, news, worth, faults } = judgeCards(input);

  const found = olds.flatMap((old) => {
    const { card } = old;
    const needs = bench.needs(old.fits);
    const own = worth(old, needs);
    // Replacing the card frees up what it cost.
    const money = Math.max(0, bench.money) + bench.cents(old.id);
    const options = news
      .filter(({ id }) => bench.cents(id) <= money)
      .map((spell) => ({
        card: spell.card,
        score: bench.scoreNow(spell, needs, bench.expensive),
      }))
      .filter((option) => option.score - own >= CLEAR_GAIN)
      .sort((a, b) => b.score - a.score)
      .slice(0, SHORTLIST);
    if (options.length === 0) return [];
    const reasons = faults(old, needs);
    if (reasons.length === 0) reasons.push({ kind: "outclassed" });
    return [{ card, own, options, reasons }];
  });

  const errors = countErrors(deck, cards);
  const offered = new Set<string>();
  const spells = found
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

  return [...spells, ...findWeakLands(input, bench, inDeck)];
}

/** Lands that only make mana, and do that clearly worse than another land would. */
function findWeakLands(
  { supply }: BuildInput,
  bench: ReturnType<typeof openWorkbench>,
  inDeck: ReadonlySet<string>,
): WeakCard[] {
  const { identity, basics, startSpells, commanders } = bench;
  const shares = colorShares(startSpells, commanders, identity);
  const valued = bench.landCards.flatMap(({ card }) => {
    const id = card.oracleId;
    const { unreliable } = landDrawbacks(card);
    const colors = unreliable
      ? []
      : colorsExpected(card, identity, basics, shares);
    return [{ card, id, colors, value: manaValueOf(card, colors, shares) }];
  });
  const plain = basics
    .map(({ card, color }) => {
      const colors = color === "C" ? [] : [color];
      const value = manaValueOf(card, colors, shares);
      return { card, id: card.oracleId, colors, value };
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, 1);
  // The builder's own order, so the options are lands it would play.
  const ranked = bench.rankLands(shares).flatMap(({ id }) => {
    const land = valued.find((other) => other.id === id);
    return land && !inDeck.has(id) && bench.fitsBracket(id) ? [land] : [];
  });
  const offered = new Set<string>();
  return valued
    .filter(
      ({ card, id }) =>
        inDeck.has(id) &&
        !isBasicLand(card) &&
        !doesMore(card) &&
        // Lands that make some colors only for some spells are too hard to compare.
        ![...landColors(card, identity).sometimes].some((color) =>
          identity.some((own) => own === color),
        ) &&
        !bench.wantedLands.some((type) => hasType(card, type)),
    )
    .sort((a, b) => a.value - b.value)
    .flatMap(({ card, id, colors, value }) => {
      const { slow, awkward, costsTurn } = landDrawbacks(card);
      // Three colors are worth a turn's wait.
      const tapped = slow === "always" && colors.length < 3;
      const reasons: WeakReason[] = [
        ...(colors.length === 0 && identity.length > 0
          ? [{ kind: "no_colors" as const }]
          : []),
        ...(tapped ? [{ kind: "tapped" as const }] : []),
        ...(awkward || costsTurn ? [{ kind: "land_cost" as const }] : []),
      ];
      // A land that is merely less good than another is fine.
      if (reasons.length === 0) return [];
      const money = Math.max(0, bench.money) + bench.cents(id);
      const better = [
        ...ranked.filter((land) => !offered.has(land.id)),
        ...plain,
      ].find(
        (land) =>
          bench.cents(land.id) <= money &&
          land.value - value >= CLEAR_LAND_GAIN &&
          colors.every((color) => land.colors.includes(color)) &&
          !(tapped && landDrawbacks(land.card).slow === "always"),
      );
      if (!better) return [];
      offered.add(better.id);
      return [
        {
          card,
          reasons,
          better: {
            card: better.card,
            owned: (supply.owned?.get(better.id) ?? 0) > 0,
            usd: supply.usd.get(better.id) ?? null,
          },
        },
      ];
    })
    .slice(0, MOST_LANDS);
}
