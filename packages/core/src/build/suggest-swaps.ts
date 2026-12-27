import { analyzeRoles, type Goal } from "../analysis/card-roles.ts";
import { analyzeMana } from "../analysis/mana.ts";
import { findProblems } from "../analysis/problems.ts";
import { hasType, isBasicLand } from "../commander/card-facts.ts";
import type { Color, CommanderDeck, RulesCard } from "../commander/types.ts";
import { validateCommanderDeck } from "../commander/validate.ts";
import { withCopies } from "../edit-deck.ts";
import { colorShares, colorsGiven } from "./build-lands.ts";
import {
  type BuildInput,
  indexCards,
  isExpensive,
  isLand,
  openWorkbench,
} from "./workbench.ts";

/** A card to play instead, and what would change. */
export interface Swap {
  card: RulesCard;
  owned: boolean;
  /** The cheapest known price in US dollars. Null if unknown. */
  usd: number | null;
  /** Goals that would gain or lose a card. `goal` is as in `BuildReason`. */
  goals: { goal: string; from: number; to: number; aim: Goal["aim"] }[];
  /** For lands: the deck's colors each one gives. */
  colors?: { from: Color[]; to: Color[] };
  /** Problems the deck has now but would not have, and the reverse. */
  solves: string[];
  causes: string[];
}

export type SwapResult =
  | { ok: true; swaps: Swap[] }
  | { ok: false; reason: "not_in_deck" | "locked" | "basic_land" };

const MOST_SWAPS = 5;
/** Check a few extra, since some may break a rule for the whole deck. */
const SHORTLIST = 15;
/** A replacement must do at least this share of what the old card did. */
const LEAST_SIMILAR = 0.5;
const SIMILAR_WEIGHT = 1.5;
const COST_DISTANCE = 0.15;
/** Most creatures can attack, so that says little about a card's job. */
const jobWeight = (goal: string) => (goal === "threat" ? 0.5 : 1);

/** Suggests cards with a similar job to one in the deck, within the same limits as building. */
export function suggestSwaps(input: BuildInput, oracleId: string): SwapResult {
  const { deck, constraints, supply } = input;
  const { cards, tagsOf } = indexCards(input);
  const old = cards.get(oracleId);
  const copies = deck.cards.find((c) => c.oracleId === oracleId)?.quantity ?? 0;
  if (!old || copies === 0) return { ok: false, reason: "not_in_deck" };
  const locked = constraints.find(
    (c) => c.oracleId === oracleId && c.kind === "require",
  );
  if (locked && copies <= locked.quantity)
    return { ok: false, reason: "locked" };
  if (isBasicLand(old)) return { ok: false, reason: "basic_land" };

  const without = withCopies(deck, oracleId, (n) => n - 1);
  const bench = openWorkbench(
    input,
    new Map(without.cards.map((card) => [card.oracleId, card.quantity])),
  );
  const { goals, counts, identity, basics, startSpells, commanders } = bench;
  const affordable = (id: string) =>
    bench.cents(id) <= Math.max(0, bench.money) && bench.fitsBracket(id);
  const jobsOf = (card: RulesCard) =>
    goals.flatMap((goal, index) =>
      goal.fits(card, tagsOf.get(card.oracleId) ?? []) ? [index] : [],
    );
  const oldJobs = jobsOf(old);

  let ranked: { card: RulesCard; score: number }[];
  if (isLand(old))
    ranked = bench
      .rankLands(colorShares(startSpells, commanders, identity))
      .filter(({ id }) => id !== oracleId && affordable(id));
  else {
    const needs = bench.needs();
    const spellCount = startSpells.reduce((n, s) => n + s.quantity, 0);
    const manaValue = startSpells.reduce(
      (n, { card, quantity }) => n + card.manaValue * quantity,
      0,
    );
    const expensive = isExpensive(manaValue, spellCount);
    const weigh = (indexes: readonly number[]) =>
      indexes.reduce(
        (sum, index) => sum + jobWeight(goals[index]?.label ?? ""),
        0,
      );
    ranked = bench.spells
      .filter(({ id }) => id !== oracleId && affordable(id))
      .flatMap((spell) => {
        const similar =
          oldJobs.length === 0
            ? 1
            : weigh(oldJobs.filter((job) => spell.fits.includes(job))) /
              weigh(oldJobs);
        return similar < LEAST_SIMILAR
          ? []
          : [
              {
                card: spell.card,
                score:
                  bench.scoreNow(spell, needs, expensive) +
                  SIMILAR_WEIGHT * similar -
                  COST_DISTANCE *
                    Math.abs(spell.card.manaValue - old.manaValue),
              },
            ];
      })
      .sort((a, b) => b.score - a.score);
  }

  const problemsOf = (next: CommanderDeck) =>
    new Map(
      (
        findProblems(next, cards, analyzeMana(next, cards, identity), {
          tagsOf,
          roles: analyzeRoles(next, cards, tagsOf),
        }) ?? []
      ).map(({ code, message }) => [`${code} ${kindOf(message)}`, message]),
    );
  const errorsOf = (next: CommanderDeck) =>
    validateCommanderDeck(next, cards).issues.filter(
      ({ severity }) => severity === "error",
    ).length;
  const before = problemsOf(deck);
  const errors = errorsOf(deck);

  const swaps: Swap[] = [];
  for (const { card } of ranked.slice(0, SHORTLIST)) {
    if (swaps.length === MOST_SWAPS) break;
    const id = card.oracleId;
    const next = withCopies(without, id, (n) => n + 1);
    if (errorsOf(next) > errors) continue;
    const after = problemsOf(next);
    const newJobs = jobsOf(card);
    swaps.push({
      card,
      owned: (supply.owned?.get(id) ?? 0) > 0,
      usd: supply.usd.get(id) ?? null,
      goals: goals.flatMap(({ label, goal }, index) => {
        const had = oldJobs.includes(index);
        const has = newJobs.includes(index);
        const rest = counts[index] ?? 0;
        return had === has
          ? []
          : [
              {
                goal: label,
                from: rest + (had ? 1 : 0),
                to: rest + (has ? 1 : 0),
                aim: goal.aim,
              },
            ];
      }),
      ...(hasType(card, "Land") && {
        colors: {
          from: colorsGiven(old, identity, basics),
          to: colorsGiven(card, identity, basics),
        },
      }),
      solves: [...before].flatMap(([key, message]) =>
        after.has(key) ? [] : [message],
      ),
      causes: [...after].flatMap(([key, message]) =>
        before.has(key) ? [] : [message],
      ),
    });
  }
  return { ok: true, swaps };
}

/** The same problem can differ only in its numbers. */
const kindOf = (message: string) => message.replace(/\d+(\.\d+)?/g, "#");
