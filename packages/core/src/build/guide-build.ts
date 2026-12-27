import { isBasicLand } from "../commander/card-facts.ts";
import type { CommanderDeck, RulesCard } from "../commander/types.ts";
import type { Conflict } from "../constraints.ts";
import { withCopies } from "../edit-deck.ts";
import {
  buildDeck,
  comboReason,
  landMoneyFrom,
  mostToSpend,
  startBuild,
} from "./build-deck.ts";
import { colorShares } from "./build-lands.ts";
import { completeCombos, rankCombos } from "./plan-combo.ts";
import {
  type BuildInput,
  type BuildReason,
  countErrors,
  indexCards,
  isLand,
  known,
  openWorkbench,
  sum,
} from "./workbench.ts";

/** Something the deck needs, and how far along it is. */
export interface GuideStep {
  /** A goal as in `BuildReason`, "open_slots" for good cards of any kind, or "lands". */
  step: string;
  have: number;
  want: number;
}
export interface GuideOption {
  card: RulesCard;
  reasons: BuildReason[];
  owned: boolean;
  /** The cheapest known price in US dollars. Null if unknown. */
  usd: number | null;
}
export type GuideResult =
  | {
      ok: true;
      /** In the order to take them. */
      steps: GuideStep[];
      /** The step the options are for. Null if every unfinished step was skipped. */
      current: string | null;
      /** Best first. Empty if nothing fits, or if only basic lands are left to add. */
      options: GuideOption[];
      /** More would fit than were asked for. */
      more: boolean;
    }
  | { ok: false; conflicts: Conflict[] };

export const OPEN_SLOTS = "open_slots";
export const LANDS = "lands";
/** Pieces of a combo that wins, in the brackets built around one. */
export const COMBO = "combo";
const USUAL_OPTIONS = 5;

/**
 * Says what the deck needs next and offers a few cards for it. The whole deck is planned again each
 * time, from what is in it now, so every step has a number that fits the room, budget and locks.
 */
export function guideBuild(
  input: BuildInput,
  /** The step to look at. Without one, the first that is neither finished nor skipped. */
  {
    step,
    skip = [],
    most = USUAL_OPTIONS,
  }: { step?: string; skip?: readonly string[]; most?: number } = {},
): GuideResult {
  const started = startBuild(input);
  if (!started.ok) return started;
  const plan = buildDeck(input);
  if (!plan.ok) return plan;

  const { start } = started;
  const { cards } = indexCards(input);
  const bench = openWorkbench(input, start);
  const { goals, counts, tagsOf, commanders, identity } = bench;
  const copiesOf = (deck: ReadonlyMap<string, number>, lands: boolean) =>
    known(deck, cards).filter(({ card }) => isLand(card) === lands);
  const total = (list: { quantity: number }[]) =>
    sum(list.map(({ quantity }) => quantity));

  const planned = new Map(plan.deck.cards.map((c) => [c.oracleId, c.quantity]));
  const plannedSpells = copiesOf(planned, false);
  const spellsNow = total(copiesOf(start, false));
  const have = new Set([...input.deck.commanders, ...start.keys()]);
  const combos = input.combos ?? [];
  const steps: GuideStep[] = [
    ...(bench.wantsCombo ? [comboStep()] : []),
    ...goals.map(({ label, goal, fits }, index) => {
      const inPlan = total(
        [
          ...commanders.map((card) => ({ card, quantity: 1 })),
          ...plannedSpells,
        ].filter(({ card }) => fits(card, tagsOf.get(card.oracleId) ?? [])),
      );
      return {
        step: label,
        have: counts[index] ?? 0,
        want: Math.min(goal.aim, inPlan),
      };
    }),
    { step: OPEN_SLOTS, have: spellsNow, want: total(plannedSpells) },
    {
      step: LANDS,
      have: total(copiesOf(start, true)),
      want: total(copiesOf(planned, true)),
    },
  ].filter(({ want }) => want > 0);

  const current =
    steps.find((each) => each.step === step) ??
    steps.find((each) => each.have < each.want && !skip.includes(each.step));
  if (!current)
    return { ok: true, steps, current: null, options: [], more: false };

  const kept: CommanderDeck = {
    ...input.deck,
    cards: [...start].map(([oracleId, quantity]) => ({ oracleId, quantity })),
  };
  const errors = countErrors(kept, cards);
  const money = Math.max(0, bench.money);
  const options: GuideOption[] = [];
  let more = false;
  for (const { card, id, reasons } of current.step === LANDS
    ? landOptions()
    : current.step === COMBO
      ? comboOptions()
      : spellOptions()) {
    const next = withCopies(kept, id, (n) => n + 1);
    if (countErrors(next, cards) > errors) continue;
    if (options.length === most) {
      more = true;
      break;
    }
    options.push({
      card,
      reasons: reasons(),
      owned: (input.supply.owned?.get(id) ?? 0) > 0,
      usd: input.supply.usd.get(id) ?? null,
    });
  }
  return { ok: true, steps, current: current.step, options, more };

  function comboStep(): GuideStep {
    const [done] = completeCombos(combos, have);
    const pieces = (
      done ?? rankCombos(combos, bench, have, bench.money)[0]?.combo
    )?.cards.filter((id) => !input.deck.commanders.includes(id));
    return {
      step: COMBO,
      have: pieces?.filter((id) => have.has(id)).length ?? 0,
      want: pieces?.length ?? 0,
    };
  }

  /** The pieces that the best combos still lack. A card in several is offered for the best one. */
  function comboOptions() {
    const needs = bench.needs();
    const offered = new Map<
      string,
      { card: RulesCard; id: string; reasons: () => BuildReason[] }
    >();
    if (completeCombos(combos, have).length === 0)
      for (const { combo, missing } of rankCombos(combos, bench, have, money))
        for (const spell of missing)
          if (!offered.has(spell.id))
            offered.set(spell.id, {
              card: spell.card,
              id: spell.id,
              reasons: () => [
                comboReason(combo, spell.id, cards),
                ...bench
                  .reasonsFor(spell, needs)
                  .filter(({ kind }) => kind !== "best_left"),
              ],
            });
    return offered.values();
  }

  function spellOptions() {
    const goal = goals.findIndex(({ label }) => label === current?.step);
    const most = mostToSpend(
      money - landMoneyFrom(money, identity.length),
      total(plannedSpells) - spellsNow,
    );
    const needs = bench.needs();
    return bench.spells
      .filter(
        ({ id, fits }) =>
          (goal < 0 || fits.includes(goal)) &&
          bench.cents(id) <= most &&
          bench.fitsBracket(id),
      )
      .map((spell) => ({
        card: spell.card,
        id: spell.id,
        score: bench.scoreNow(spell, needs, bench.expensive),
        reasons: () => bench.reasonsFor(spell, needs),
      }))
      .sort((a, b) => b.score - a.score);
  }

  function landOptions() {
    const left = copiesOf(planned, true).filter(
      ({ card }) => !isBasicLand(card) && !start.has(card.oracleId),
    ).length;
    if (left === 0) return [];
    const most = mostToSpend(money, left);
    // Judged by the colors of the finished plan, as lands may be picked before the other cards.
    return bench
      .rankLands(colorShares(plannedSpells, commanders, identity))
      .filter(({ id }) => bench.cents(id) <= most && bench.fitsBracket(id))
      .map(({ card, id, colors, sets }) => ({
        card,
        id,
        reasons: (): BuildReason[] => [
          { kind: "land", colors },
          ...bench.generalReasons(id, sets),
        ],
      }));
  }
}
