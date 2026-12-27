import { COLORS, deckFaces, hasType } from "../commander/card-facts.ts";
import { DECK_SIZE } from "../commander/config.ts";
import type { Color, CommanderDeck, RulesCard } from "../commander/types.ts";
import {
  probabilityOfAtLeast,
  probabilityOfExactly,
} from "../hypergeometric.ts";
import {
  canSearchFor,
  isSpellOrLand,
  landColors,
  type ManaColor,
} from "./land-colors.ts";

const OPENING_HAND = 7;
/** Keep 2 to 5 lands, otherwise take the free mulligan and keep that hand. */
const KEEP = [2, 3, 4, 5];
/** Plays up to this turn aim for the higher chance, since later turns build on them. */
const EARLY_TURN = 3;
const EARLY_GOAL = 0.9;
const LATER_GOAL = 0.85;
/** Costlier spells are judged as if cast on this turn. */
const LAST_TURN = 10;
const LAND_DROP_TURNS = [3, 4, 5];
/** The last column of the curve holds this mana value and everything above. */
const CURVE_END = 7;

export interface ColorNeed {
  color: ManaColor;
  /** Lands that make this color, counting fetch lands that can find one. */
  lands: number;
  /** Further lands that make it only with a condition. Left out of the odds. */
  conditional: number;
  /** The spell furthest from its goal. Missing if nothing needs this color, or the deck is unfinished. */
  hardest?: {
    oracleId: string;
    /** Mana of this color in its cost. */
    symbols: number;
    turn: number;
    /** Chance of having the color by that turn, when you have that many lands. */
    chance: number;
    goal: number;
    /** Lands of this color that would reach the goal. Missing if no number of them would. */
    landsForGoal?: number;
  };
}

export interface ManaAnalysis {
  lands: number;
  /** Spells with a land on the back. Not counted in `lands`. */
  spellsWithLandBack: number;
  /** Of the cards that are not lands. Zero if there are none. */
  averageManaValue: number;
  /** Nonland cards by mana value, commanders included. */
  curve: number[];
  /** Chance of having seen a land for every turn so far. Empty until the deck is full. */
  landDrops: { turn: number; chance: number }[];
  colors: ColorNeed[];
}

/** Seven cards and one draw each turn. Nobody skips a draw in multiplayer. */
const cardsSeen = (library: number, turn: number) =>
  Math.min(library, OPENING_HAND + turn);

/** Chance of having seen at least `turn` lands by that turn, with one free mulligan. */
export function landDropChance(
  library: number,
  lands: number,
  turn: number,
): number {
  const opening = { deckSize: library, successes: lands, draws: OPENING_HAND };
  let kept = 0;
  let hit = 0;
  for (const inHand of KEEP) {
    if (inHand > lands) break;
    const chance = probabilityOfExactly(opening, inHand);
    // With almost only lands, a hand with few of them cannot happen.
    if (chance === 0) continue;
    kept += chance;
    hit +=
      chance *
      probabilityOfAtLeast(
        {
          deckSize: library - OPENING_HAND,
          successes: lands - inHand,
          draws: turn,
        },
        turn - inHand,
      );
  }
  const afterMulligan = probabilityOfAtLeast(
    { ...opening, draws: cardsSeen(library, turn) },
    turn,
  );
  return hit + (1 - kept) * afterMulligan;
}

/** Chance of enough lands of one color by a turn, given at least one land for each turn. */
export function colorChance(
  library: number,
  lands: number,
  sources: number,
  symbols: number,
  turn: number,
): number {
  const draws = cardsSeen(library, turn);
  let enoughLands = 0;
  let both = 0;
  for (let seen = turn; seen <= Math.min(draws, lands); seen++) {
    const chance = probabilityOfExactly(
      { deckSize: library, successes: lands, draws },
      seen,
    );
    enoughLands += chance;
    both +=
      chance *
      probabilityOfAtLeast(
        { deckSize: lands, successes: sources, draws: seen },
        symbols,
      );
  }
  return enoughLands === 0 ? 0 : both / enoughLands;
}

/** The fewest lands of a color that reach a goal. More lands never hurt, so halving finds it. */
export function landsForGoal(
  library: number,
  lands: number,
  symbols: number,
  turn: number,
  goal: number,
): number | undefined {
  if (colorChance(library, lands, lands, symbols, turn) < goal)
    return undefined;
  let low = 0;
  let high = lands;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (colorChance(library, lands, middle, symbols, turn) >= goal)
      high = middle;
    else low = middle + 1;
  }
  return low;
}

/** Nobody wants to cast an X spell for nothing, so each X is judged as this much mana. */
const X_VALUE = 2;

/** The turn a cost can first be paid with one land a turn, and its plain colored symbols. */
function readCost(cost: string) {
  let value = 0;
  const symbols = new Map<ManaColor, number>();
  for (const [, symbol = ""] of cost.matchAll(/\{([^}]+)\}/g)) {
    if (symbol === "X") {
      value += X_VALUE;
      continue;
    }
    // Hybrid symbols such as {2/W} count at their larger side. They can be paid in more than one way,
    // so they do not demand a color.
    value += Number.parseInt(symbol, 10) || (/^\d/.test(symbol) ? 0 : 1);
    if (/^[WUBRGC]$/.test(symbol)) {
      const color = symbol as ManaColor;
      symbols.set(color, (symbols.get(color) ?? 0) + 1);
    }
  }
  return { turn: Math.min(LAST_TURN, Math.max(1, value)), symbols };
}

/**
 * Curve, land count and color sources. Only lands count as sources: mana rocks, tapped lands and card
 * draw are not modelled. Cards missing from `cards` are skipped.
 */
export function analyzeMana(
  deck: CommanderDeck,
  cards: ReadonlyMap<string, RulesCard>,
  identity: readonly Color[],
): ManaAnalysis {
  const known = (list: CommanderDeck["cards"]) =>
    list.flatMap(({ oracleId, quantity }) => {
      const card = cards.get(oracleId);
      return card ? [{ card, quantity }] : [];
    });
  const library = known(deck.cards);
  const total = (list: readonly { quantity: number }[]) =>
    list.reduce((sum, { quantity }) => sum + quantity, 0);
  const lands = library.filter(({ card }) => hasType(card, "Land"));
  const spells = [
    ...known(deck.commanders.map((oracleId) => ({ oracleId, quantity: 1 }))),
    ...library,
  ].filter(({ card }) => !hasType(card, "Land"));

  const curve = Array.from({ length: CURVE_END + 1 }, () => 0);
  for (const { card, quantity } of spells) {
    const column = Math.min(CURVE_END, Math.floor(card.manaValue));
    curve[column] = (curve[column] ?? 0) + quantity;
  }

  const landCount = total(lands);
  const librarySize = deck.cards.reduce((sum, card) => sum + card.quantity, 0);
  // Odds for half a deck would mislead.
  const full = librarySize + deck.commanders.length >= DECK_SIZE;

  const own = lands.map(({ card, quantity }) => ({
    card,
    quantity,
    ...landColors(card, identity),
  }));
  const sources = own.map(({ card, quantity, always, sometimes }) => {
    const colors = new Set(always);
    for (const other of own)
      if (canSearchFor(card, other.card))
        for (const color of other.always) colors.add(color);
    return { quantity, always: colors, sometimes };
  });

  const costs = spells.flatMap(({ card }) =>
    deckFaces(card).map((face) => ({
      oracleId: card.oracleId,
      ...readCost(face.manaCost),
    })),
  );
  const chances = new Map<string, number>();
  const colors = ([...COLORS, "C"] as const)
    .filter(
      (color) =>
        identity.some((each) => each === color) ||
        costs.some(({ symbols }) => symbols.has(color)),
    )
    .map((color): ColorNeed => {
      const making = total(sources.filter((land) => land.always.has(color)));
      const conditional = total(
        sources.filter(
          (land) => !land.always.has(color) && land.sometimes.has(color),
        ),
      );
      let hardest: ColorNeed["hardest"];
      for (const { oracleId, turn, symbols: needed } of full ? costs : []) {
        const symbols = needed.get(color);
        if (!symbols) continue;
        const key = `${color} ${symbols} ${turn}`;
        const chance =
          chances.get(key) ??
          colorChance(librarySize, landCount, making, symbols, turn);
        chances.set(key, chance);
        const goal = turn <= EARLY_TURN ? EARLY_GOAL : LATER_GOAL;
        if (!hardest || chance - goal < hardest.chance - hardest.goal)
          hardest = { oracleId, symbols, turn, chance, goal };
      }
      if (hardest) {
        const enough = landsForGoal(
          librarySize,
          landCount,
          hardest.symbols,
          hardest.turn,
          hardest.goal,
        );
        if (enough !== undefined) hardest.landsForGoal = enough;
      }
      return {
        color,
        lands: making,
        conditional,
        ...(hardest && { hardest }),
      };
    });

  const spellCount = total(spells);
  return {
    lands: landCount,
    spellsWithLandBack: total(
      library.filter(({ card }) => isSpellOrLand(card)),
    ),
    averageManaValue:
      spellCount === 0
        ? 0
        : spells.reduce((sum, s) => sum + s.card.manaValue * s.quantity, 0) /
          spellCount,
    curve,
    landDrops: full
      ? LAND_DROP_TURNS.map((turn) => ({
          turn,
          chance: landDropChance(librarySize, landCount, turn),
        }))
      : [],
    colors,
  };
}
