import { analyzeRoles } from "../analysis/card-roles.ts";
import { analyzeMana, type ManaAnalysis } from "../analysis/mana.ts";
import { findProblems, type Problem } from "../analysis/problems.ts";
import type { Color, CommanderDeck } from "../commander/types.ts";
import { type BuildInput, indexCards } from "./workbench.ts";

/** The numbers and warning signs of a full deck, as the stats show them. */
export function judgeDeck(
  input: BuildInput,
  deck: CommanderDeck,
  identity: readonly Color[],
): {
  mana: ManaAnalysis;
  problems: Problem[];
  lands?: { min: number; max: number };
} {
  const { cards, tagsOf } = indexCards(input);
  const mana = analyzeMana(deck, cards, identity);
  const roles = analyzeRoles(deck, cards, tagsOf, input.limits.bracket);
  return {
    mana,
    problems:
      findProblems(
        deck,
        cards,
        mana,
        { tagsOf, roles },
        { pairs: input.twoCardCombos ?? [], bracket: input.limits.bracket },
      ) ?? [],
    ...(roles.suggestedLands && { lands: roles.suggestedLands }),
  };
}

/** Says which problems of the deck a changed deck would not have, and which it has instead. */
export function compareProblems(input: BuildInput, identity: readonly Color[]) {
  const problemsOf = (deck: CommanderDeck) =>
    new Map(
      judgeDeck(input, deck, identity).problems.map(({ code, message }) => [
        `${code} ${kindOf(message)}`,
        message,
      ]),
    );
  const before = problemsOf(input.deck);
  return (next: CommanderDeck): { solves: string[]; causes: string[] } => {
    const after = problemsOf(next);
    const missing = (from: Map<string, string>, to: Map<string, string>) =>
      [...from].flatMap(([key, message]) => (to.has(key) ? [] : [message]));
    return { solves: missing(before, after), causes: missing(after, before) };
  };
}

/** The same problem can differ only in its numbers. */
const kindOf = (message: string) => message.replace(/\d+(\.\d+)?/g, "#");
