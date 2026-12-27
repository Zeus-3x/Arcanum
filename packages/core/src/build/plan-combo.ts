import type { openWorkbench, Spell, WinningCombo } from "./workbench.ts";

/** Results that end the game by themselves. */
const WINS =
  /^(?:(?:near-)?infinite (?:(?:combat )?damage|lifeloss|mill|turns|combat phases|creature tokens with haste)|win the game|each opponent loses the game)/i;
/** The same, but against a single opponent. */
const ONE_OPPONENT =
  /^(?:near-)?infinite (?:damage|lifeloss|mill) (?:to|for)|^target opponent loses the game/i;

/** Starting values, tuned by reading what is chosen for many commanders. In the units of a card's score. */
const VALUE = {
  /** Per card to find beyond the first. */
  piece: 1.5,
  /** It only beats one opponent. */
  oneOpponent: 2,
  /** How much of the score comes from the worst piece, and not from the average. */
  worstPiece: 0.5,
};
/** What each condition of a combo takes off. The first that matches counts. */
const CONDITIONS: [RegExp, number][] = [
  // This takes another certain card.
  [/indestructible/i, 2.5],
  // Met by waiting a turn or by playing the pieces.
  [/summoning sickness\.?$|attached to|on the battlefield\.?$|chosen with/i, 0],
  // Any deck does this sooner or later.
  [
    /^you have a way to (?:gain life|draw|make an opponent lose life|deal damage)/i,
    0.4,
  ],
  // These take another certain card, or a deck built for it.
  [
    /^you have a way to|\bno \w+ cards in\b|cannot be? ?block|can ?not block|can't block/i,
    2.5,
  ],
  [/at least (?:[3-9]|\d\d|three|four|five|six|seven|eight|nine|ten)\b/i, 1.5],
];
const OTHER_CONDITION = 0.7;
/** The most of the budget to spend on it. */
const MONEY_SHARE = 0.35;

export interface ComboPlan {
  combo: WinningCombo;
  /** The cards still to add. */
  missing: Spell[];
  score: number;
}

const manaIn = (mana: string) =>
  [...mana.matchAll(/\{([^}]+)\}/g)].reduce(
    (total, [, symbol = ""]) => total + (Number(symbol) || 1),
    0,
  );

const conditionsCost = (prerequisites: string) =>
  prerequisites
    .split("\n")
    .filter((line) => line.trim() !== "")
    .reduce(
      (total, line) =>
        total +
        (CONDITIONS.find(([pattern]) => pattern.test(line))?.[1] ??
          OTHER_CONDITION),
      0,
    );

/** The result that wins, if any does. */
export const winningResult = (results: readonly string[]) =>
  results.find((result) => WINS.test(result)) ??
  results.find((result) => ONE_OPPONENT.test(result));

const winsWith = (results: readonly string[]) =>
  winningResult(results) !== undefined;

/** The winning combos that these cards make. */
export const completeCombos = (
  combos: readonly WinningCombo[],
  have: ReadonlySet<string>,
) =>
  combos.filter(
    ({ cards, results }) =>
      winsWith(results) && cards.every((id) => have.has(id)),
  );

/**
 * Winning combos the deck could have within its limits, best first. The pieces must be good cards for this deck
 * too, as most games end before a combo is found. Those in the deck already count as found.
 */
export function rankCombos(
  combos: readonly WinningCombo[],
  bench: ReturnType<typeof openWorkbench>,
  have: ReadonlySet<string>,
  money: number,
): ComboPlan[] {
  const spells = new Map(bench.spells.map((spell) => [spell.id, spell]));
  return combos
    .flatMap(({ ...combo }): ComboPlan[] => {
      if (!winsWith(combo.results)) return [];
      const ids = combo.cards.filter((id) => !have.has(id));
      const missing = ids.flatMap((id) => {
        const spell = spells.get(id);
        return spell && !spell.used ? [spell] : [];
      });
      if (
        missing.length < ids.length ||
        missing.some(
          ({ id }) =>
            !bench.fitsBracket(
              id,
              ids.filter((other) => other !== id),
            ),
        ) ||
        missing.reduce((total, { id }) => total + bench.cents(id), 0) >
          money * MONEY_SHARE
      )
        return [];
      const scores = missing.map(({ score }) => score);
      const average =
        scores.reduce((total, score) => total + score, 0) /
        Math.max(1, scores.length);
      const worst = Math.min(average, ...scores);
      return [
        {
          combo,
          missing,
          score:
            bench.comboPace.quality *
              (average + VALUE.worstPiece * (worst - average)) -
            VALUE.piece * Math.max(0, missing.length - 1) -
            // The mana it takes often includes casting the pieces.
            bench.comboPace.mana *
              Math.max(
                manaIn(combo.mana),
                missing.reduce((total, { cost }) => total + cost, 0),
              ) -
            conditionsCost(combo.prerequisites) -
            (combo.results.some(
              (result) => WINS.test(result) && !ONE_OPPONENT.test(result),
            )
              ? 0
              : VALUE.oneOpponent),
        },
      ];
    })
    .sort((a, b) => b.score - a.score || (a.combo.id < b.combo.id ? -1 : 1));
}
