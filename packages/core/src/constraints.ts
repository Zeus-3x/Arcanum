import { COMPANIONS, DECK_SIZE } from "./commander/config.ts";
import { rulebreakerOf } from "./commander/rulebreakers.ts";
import type { CommanderDeck, RulesCard } from "./commander/types.ts";
import { validateCommanderDeck } from "./commander/validate.ts";

/** A player's lasting instruction about one card. Kept apart from the deck, so it survives any change to it. */
export interface CardConstraint {
  oracleId: string;
  /** `require` and `exclude` are hard rules. `prefer` only guides suggestions. */
  kind: "require" | "exclude" | "prefer";
  /** Copies needed. Only meaningful for `require`. */
  quantity: number;
}

export interface Conflict {
  code: string;
  message: string;
  /** Oracle IDs of the cards involved. */
  cards: string[];
  /** Ways out, for the player to choose from. We never pick one silently. */
  resolutions: Resolution[];
}

export type Resolution =
  | "remove_constraint"
  | "reduce_quantity"
  | "change_commander"
  | "choose_color"
  | "remove_from_deck"
  | "confirm_commander_change"
  | "change_companion"
  | "allow_card"
  | "allow_unowned"
  | "import_collection"
  | "raise_budget"
  | "remove_budget"
  | "raise_bracket";

const COMMANDER_PROBLEMS = new Set([
  "no_commander",
  "ineligible_commander",
  "invalid_commander_pair",
  "too_many_commanders",
  "missing_color_choice",
]);

export function copiesOf(deck: CommanderDeck): Map<string, number> {
  const copies = new Map<string, number>();
  for (const id of deck.commanders) copies.set(id, (copies.get(id) ?? 0) + 1);
  for (const { oracleId, quantity } of deck.cards)
    copies.set(oracleId, (copies.get(oracleId) ?? 0) + quantity);
  return copies;
}

/** Hard constraints this deck breaks. An empty result does not mean the deck is legal. */
export function brokenConstraints(
  deck: CommanderDeck,
  constraints: readonly CardConstraint[],
  nameOf: (oracleId: string) => string,
): Conflict[] {
  const copies = copiesOf(deck);
  return constraints.flatMap(({ oracleId, kind, quantity }): Conflict[] => {
    const have = copies.get(oracleId) ?? 0;
    if (kind === "require" && have < quantity) {
      return [
        {
          code: "required_card_missing",
          message: `${nameOf(oracleId)} is locked: the deck needs ${quantity} and would have ${have}`,
          cards: [oracleId],
          resolutions:
            quantity > 1
              ? ["reduce_quantity", "remove_constraint"]
              : ["remove_constraint"],
        },
      ];
    }
    if (kind === "exclude" && (have > 0 || deck.companion === oracleId)) {
      return [
        {
          code: "excluded_card_present",
          message: `${nameOf(oracleId)} is excluded but would be in the deck`,
          cards: [oracleId],
          resolutions: ["remove_from_deck", "remove_constraint"],
        },
      ];
    }
    return [];
  });
}

/**
 * Checks whether the locked cards could ever fit in one legal deck, before trying to build it.
 * Color checks wait until there is a commander, because cards can be locked first.
 */
export function preflightConstraints(
  deck: Pick<CommanderDeck, "commanders" | "companion" | "chosenColors">,
  constraints: readonly CardConstraint[],
  catalog: ReadonlyMap<string, RulesCard>,
): Conflict[] {
  const commanders = new Map<string, number>();
  for (const id of deck.commanders)
    commanders.set(id, (commanders.get(id) ?? 0) + 1);
  const cards = constraints
    .filter(({ kind }) => kind === "require")
    .map(({ oracleId, quantity }) => ({
      oracleId,
      quantity: quantity - (commanders.get(oracleId) ?? 0),
    }))
    .filter(({ quantity }) => quantity > 0);
  const total =
    deck.commanders.length +
    cards.reduce((sum, card) => sum + card.quantity, 0);
  const { issues } = validateCommanderDeck({ ...deck, cards }, catalog);
  const mayGrow =
    deck.commanders.length === 0 ||
    deck.commanders.some((id) => {
      const card = catalog.get(id);
      const rule = card && rulebreakerOf(card);
      return typeof rule === "object" && rule.noMaximumSize;
    });
  // The deck is not finished, so a companion that wants a bigger one can still get it.
  const sizeCanWait =
    mayGrow &&
    COMPANIONS.get(deck.companion ?? "")?.rule === "twenty_extra_cards";

  return issues.flatMap((issue): Conflict[] => {
    const { code, message, cards: involved } = issue;
    if (issue.severity === "warning") return [];
    if (code === "companion_condition" && sizeCanWait) return [];
    if (code === "wrong_deck_size") {
      // Too few is expected here. The validator already allows for commanders without a maximum.
      if (total <= DECK_SIZE) return [];
      return [
        {
          code: "too_many_required_cards",
          message: `The locked cards and commanders take ${total} slots, which is more than a deck can hold`,
          cards: cards.map((card) => card.oracleId),
          resolutions: ["remove_constraint", "reduce_quantity"],
        },
      ];
    }
    if (
      deck.commanders.length === 0 &&
      (code === "no_commander" || code === "outside_color_identity")
    )
      return [];
    let resolutions: Resolution[] = ["remove_constraint"];
    if (code === "missing_color_choice") resolutions = ["choose_color"];
    else if (code === "too_many_copies") resolutions = ["reduce_quantity"];
    else if (code.includes("companion")) resolutions = ["change_companion"];
    else if (
      involved.length > 0 &&
      involved.every((id) => id === deck.companion)
    )
      resolutions = ["change_companion", "change_commander"];
    else if (
      COMMANDER_PROBLEMS.has(code) ||
      involved.every((id) => commanders.has(id))
    )
      resolutions = ["change_commander"];
    else if (
      code === "outside_color_identity" ||
      code === "too_many_extra_colors"
    )
      resolutions = ["change_commander", "remove_constraint"];
    return [{ code, message, cards: involved, resolutions }];
  });
}
