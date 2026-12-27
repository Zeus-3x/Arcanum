import { isBasicLand } from "./commander/card-facts.ts";
import { BRACKETS, GAME_CHANGERS } from "./commander/config.ts";
import type { CommanderDeck, RulesCard } from "./commander/types.ts";
import {
  type CardConstraint,
  type Conflict,
  preflightConstraints,
  type Resolution,
} from "./constraints.ts";

/** Hard limits for building a deck. A missing one means no limit. */
export interface BuildLimits {
  /** The most to spend on cards the player does not own, in US dollars. */
  budgetUsd?: number | undefined;
  /** Use only cards from the player's collection. Basic lands are always allowed. */
  ownedOnly?: boolean | undefined;
  /** The highest bracket the deck should fit, from 1 to 5. */
  bracket?: number | undefined;
  /** Brackets 4 and 5 are built around a combo unless the player does not want that. */
  noCombos?: boolean | undefined;
}

export interface CardSupply {
  /** The cheapest known price of each card. A missing price is unknown, not free. */
  usd: ReadonlyMap<string, number>;
  /** Copies owned. Null if the player has not imported a collection. */
  owned: ReadonlyMap<string, number> | null;
}

export interface BuildCheck {
  status: "ready" | "needs_commander" | "impossible";
  conflicts: Conflict[];
}

const dollars = (amount: number) => `$${amount.toFixed(2)}`;
const plural = (count: number, one: string, many: string) =>
  count === 1 ? one : many;

/**
 * Checks whether the commanders, locked cards and limits could fit in one deck, before building it. It
 * never drops a lock or bends a limit: the player chooses the way out.
 */
export function checkBuildRequest(
  deck: Pick<CommanderDeck, "commanders" | "companion" | "chosenColors">,
  constraints: readonly CardConstraint[],
  limits: BuildLimits,
  cards: ReadonlyMap<string, RulesCard>,
  supply: CardSupply,
): BuildCheck {
  const conflicts = [
    ...preflightConstraints(deck, constraints, cards),
    ...limitConflicts(deck, constraints, limits, cards, supply),
  ];
  return {
    status:
      conflicts.length > 0
        ? "impossible"
        : deck.commanders.length === 0
          ? "needs_commander"
          : "ready",
    conflicts,
  };
}

function limitConflicts(
  deck: Pick<CommanderDeck, "commanders" | "companion">,
  constraints: readonly CardConstraint[],
  { budgetUsd, ownedOnly, bracket }: BuildLimits,
  cards: ReadonlyMap<string, RulesCard>,
  { usd, owned }: CardSupply,
): Conflict[] {
  const conflicts: Conflict[] = [];
  const nameOf = (id: string) =>
    cards.get(id)?.name ?? "A card no longer in the catalog";
  const names = (ids: string[]) => ids.map(nameOf).join(", ");

  /** Copies of each card the finished deck must have. */
  const needed = new Map<string, number>();
  for (const id of [
    ...deck.commanders,
    ...(deck.companion ? [deck.companion] : []),
  ])
    needed.set(id, 1);
  for (const { oracleId, kind, quantity } of constraints)
    if (kind === "require")
      needed.set(oracleId, Math.max(quantity, needed.get(oracleId) ?? 0));

  /** Ways to stop needing these cards. Only a lock can be unlocked. */
  const dropping = (ids: string[]): Resolution[] => {
    const isCommander = (id: string) => deck.commanders.includes(id);
    const isCompanion = (id: string) => id === deck.companion;
    return [
      ...(ids.some((id) => !isCommander(id) && !isCompanion(id))
        ? (["remove_constraint"] as const)
        : []),
      ...(ids.some(isCommander) ? (["change_commander"] as const) : []),
      ...(ids.some(isCompanion) ? (["change_companion"] as const) : []),
    ];
  };

  const contradictory = constraints
    .filter(({ oracleId, kind }) => kind === "exclude" && needed.has(oracleId))
    .map(({ oracleId }) => oracleId);
  if (contradictory.length > 0)
    conflicts.push({
      code: "locked_and_excluded",
      message: `The deck must contain ${names(contradictory)}, but you also excluded ${plural(contradictory.length, "it", "them")}`,
      cards: contradictory,
      resolutions: ["allow_card", ...dropping(contradictory)],
    });

  const missing = [...needed].flatMap(([id, copies]) => {
    const card = cards.get(id);
    const short = copies - (owned?.get(id) ?? 0);
    return short > 0 && !(card && isBasicLand(card)) ? [{ id, short }] : [];
  });
  if (ownedOnly && !owned)
    conflicts.push({
      code: "no_collection",
      message:
        "You chose to use only cards you own, but have not imported a collection",
      cards: [],
      resolutions: ["import_collection", "allow_unowned"],
    });
  else if (ownedOnly && missing.length > 0)
    conflicts.push({
      code: "not_owned",
      message: `You chose to use only cards you own, but do not own enough of ${names(missing.map(({ id }) => id))}`,
      cards: missing.map(({ id }) => id),
      resolutions: ["allow_unowned", ...dropping(missing.map(({ id }) => id))],
    });

  if (budgetUsd !== undefined) {
    const unpriced = missing.filter(({ id }) => !usd.has(id));
    if (unpriced.length > 0)
      conflicts.push({
        code: "price_unknown",
        message: `We cannot check your budget, because we have no price for ${names(unpriced.map(({ id }) => id))}`,
        cards: unpriced.map(({ id }) => id),
        resolutions: [
          "remove_budget",
          ...dropping(unpriced.map(({ id }) => id)),
        ],
      });
    const priced = missing
      .map(({ id, short }) => ({ id, cost: short * (usd.get(id) ?? 0) }))
      .filter(({ cost }) => cost > 0)
      .sort((a, b) => b.cost - a.cost);
    // Whole cents, so adding prices never goes over by a rounding error.
    const cents = priced.reduce(
      (sum, { cost }) => sum + Math.round(cost * 100),
      0,
    );
    if (cents > Math.round(budgetUsd * 100))
      conflicts.push({
        code: "over_budget",
        message: `The cards this deck must contain cost about ${dollars(cents / 100)} to buy, over your budget of ${dollars(budgetUsd)}. The most expensive is ${nameOf(priced[0]?.id ?? "")}`,
        cards: priced.map(({ id }) => id),
        resolutions: ["raise_budget", ...dropping(priced.map(({ id }) => id))],
      });
  }

  const level = BRACKETS.find(({ number }) => number === bracket);
  if (level) {
    const gameChangers = [...needed.keys()].filter((id) =>
      GAME_CHANGERS.has(id),
    );
    const fastMana = gameChangers.filter(
      (id) => GAME_CHANGERS.get(id) === "permanent_fast_mana",
    );
    for (const { found, limit, what } of [
      {
        found: gameChangers,
        limit: level.max_game_changers,
        what: "Game Changers",
      },
      {
        found: fastMana,
        limit: level.max_permanent_fast_mana_game_changers,
        what: "fast mana Game Changers",
      },
    ])
      if (limit !== null && found.length > limit) {
        conflicts.push({
          code: "bracket_limit",
          message: `Bracket ${level.number} (${level.name}) allows ${limit === 0 ? "no" : `up to ${limit}`} ${what}, but the deck must contain ${names(found)}`,
          cards: found,
          resolutions: ["raise_bracket", ...dropping(found)],
        });
        // The second limit would only repeat it.
        break;
      }
  }
  return conflicts;
}
