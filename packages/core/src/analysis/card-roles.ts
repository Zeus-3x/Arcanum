import { hasType } from "../commander/card-facts.ts";
import { DECK_SIZE } from "../commander/config.ts";
import type { CommanderDeck, RulesCard } from "../commander/types.ts";
import { PLAN_TAGS } from "./plans.ts";
import {
  fitsPart,
  mainCreatureType,
  THEME_TAGS,
  THEMES,
  type Theme,
} from "./themes.ts";

/**
 * What cards do in a deck, read from Scryfall's community tags. A tag also counts for its parent tags.
 * On a random sample, about one role in six was wrong, so these are suggestions.
 */
const ROLE_TAGS = {
  ramp: {
    any: ["mana-rock", "mana-dork", "land-ramp", "extra-land", "ramp"],
    not: ["ritual"],
  },
  card_draw: {
    any: ["pure-draw", "draw-engine", "burst-draw", "wheel"],
    not: ["cantrip"],
  },
  spot_removal: { any: ["spot-removal"] },
  sweeper: { any: ["sweeper"] },
  card_selection: { any: ["cantrip", "loot", "rummage", "impulse"] },
  tutor: { any: ["tutor"], not: ["tutor-land-basic"] },
  recursion: { any: ["recursion"], not: ["recursion-self"] },
  stack_interaction: { any: ["counterspell"] },
  protection: { any: ["protection"] },
  graveyard_interaction: { any: ["hate-graveyard", "sweeper-graveyard"] },
  land_interaction: { any: ["removal-land", "hate-nonbasic-land"] },
  resource_denial: { any: ["tax", "hatebear", "cast-tax"] },
  burst_mana: { any: ["ritual", "ritual-untap"] },
  cost_reduction: { any: ["cost-reducer"] },
  sacrifice_outlet: { any: ["sacrifice-outlet"] },
  token_maker: { any: ["repeatable-creature-tokens", "multiple-bodies"] },
  mana_sink: { any: ["mana-sink"] },
  finisher: {
    any: [
      "overrun",
      "alternate-win-condition",
      "blood-artist-ability",
      "extra-combat-phase",
    ],
  },
} satisfies Record<string, { any: string[]; not?: string[] }>;

export type Role = keyof typeof ROLE_TAGS;
const ROLES = Object.entries(ROLE_TAGS) as [
  Role,
  { any: string[]; not?: string[] },
][];

/** Every tag the roles, themes and plans depend on. If one disappears, its count would silently become zero. */
export const TAGS_IN_USE: readonly string[] = [
  ...new Set([
    ...ROLES.flatMap(([, { any, not = [] }]) => [...any, ...not]),
    ...THEME_TAGS,
    ...PLAN_TAGS,
  ]),
];

export function rolesOf(tags: readonly string[]): Role[] {
  const has = new Set(tags);
  return ROLES.filter(
    ([, { any, not = [] }]) =>
      any.some((tag) => has.has(tag)) && !not.some((tag) => has.has(tag)),
  ).map(([role]) => role);
}

export interface Goal {
  min: number;
  aim: number;
  max: number;
}
/**
 * Starting points for a deck without a chosen theme. Official Commander decks since 2022 have a median
 * of 14 ramp, 12 card draw, 9 single removal and 3 board wipes when counted this way.
 */
export const ROLE_GOALS: Partial<Record<Role, Goal>> = {
  ramp: { min: 8, aim: 10, max: 17 },
  card_draw: { min: 8, aim: 12, max: 16 },
  spot_removal: { min: 7, aim: 12, max: 15 },
  sweeper: { min: 2, aim: 6, max: 7 },
};

/**
 * Brackets 4 and 5 end games in about five turns or fewer. Those decks find their best cards, stop others from
 * winning, and have less time for board wipes. Starting values, like the goals above.
 */
const FAST_GOALS: Record<
  number,
  { tutor: Goal; stack_interaction: Goal; sweeper: Goal }
> = {
  4: {
    tutor: { min: 3, aim: 5, max: 8 },
    stack_interaction: { min: 4, aim: 7, max: 10 },
    sweeper: { min: 1, aim: 2, max: 3 },
  },
  5: {
    tutor: { min: 5, aim: 8, max: 12 },
    stack_interaction: { min: 6, aim: 10, max: 14 },
    sweeper: { min: 0, aim: 1, max: 2 },
  },
};

/** How many cards of each role to aim for. */
export function roleGoals(
  theme: Theme | undefined,
  bracket: number | undefined,
  /** Only blue has enough counterspells to ask for them. */
  hasBlue: boolean,
): Partial<Record<Role, Goal>> {
  const goals = theme?.goals ?? ROLE_GOALS;
  const fast = FAST_GOALS[bracket ?? 0];
  if (!fast) return goals;
  const { stack_interaction, ...others } = fast;
  return { ...goals, ...others, ...(hasBlue && { stack_interaction }) };
}

/** Official decks run up to about this many lands fewer than the formula. */
const LAND_RANGE = 3;
const CHEAP = 2;
const HELPS_FIND_LANDS: Role[] = ["ramp", "card_draw", "card_selection"];

/** Cheap cards that help find lands, so the deck needs fewer. */
export const cheapHelp = (card: RulesCard, tags: readonly string[]) =>
  card.manaValue <= CHEAP &&
  rolesOf(tags).some((role) => HELPS_FIND_LANDS.includes(role));

/** Frank Karsten's 2022 formula for 99 cards, fitted to tournament decks and scaled up. */
export const mostLands = (averageManaValue: number, cheapHelpers: number) =>
  Math.round(31.42 + 3.13 * averageManaValue - 0.28 * cheapHelpers);

export interface RoleCount {
  role: Role;
  count: number;
  /** Oracle IDs. */
  cards: string[];
  goal?: Goal;
}
export interface PartCount {
  name: string;
  count: number;
  /** Oracle IDs. */
  cards: string[];
  goal: Goal;
}
export interface RoleAnalysis {
  /** What the chosen theme needs, beside roles. Empty without a theme. */
  parts: PartCount[];
  /** Roles with a goal, even when empty, and every other role in the deck. */
  roles: RoleCount[];
  /** Cards nobody has tagged, so their roles are unknown. Lands are left out. */
  untagged: string[];
  /** Missing until the deck is full. */
  suggestedLands?: { min: number; max: number };
}

export function analyzeRoles(
  deck: CommanderDeck,
  cards: ReadonlyMap<string, RulesCard>,
  tagsOf: ReadonlyMap<string, readonly string[]>,
  /** The highest bracket the deck may be, if chosen. */
  bracket?: number,
): RoleAnalysis {
  const theme: Theme | undefined = deck.theme && THEMES[deck.theme];
  const goals = roleGoals(
    theme,
    bracket,
    deck.commanders.some((id) => cards.get(id)?.colorIdentity.includes("U")),
  );
  const found = new Map<Role, RoleCount>(
    ROLES.map(([role]) => {
      const goal = goals[role];
      return [role, { role, count: 0, cards: [], ...(goal && { goal }) }];
    }),
  );
  const known: { card: RulesCard; quantity: number }[] = [];
  const untagged: string[] = [];
  let size = 0;
  let spells = 0;
  let manaValue = 0;
  let cheapHelpers = 0;
  for (const { oracleId, quantity, leads } of [
    ...deck.commanders.map((id) => ({
      oracleId: id,
      quantity: 1,
      leads: true,
    })),
    ...deck.cards.map((card) => ({ ...card, leads: false })),
  ]) {
    size += quantity;
    const card = cards.get(oracleId);
    if (!card) continue;
    known.push({ card, quantity });
    const tags = tagsOf.get(oracleId);
    const roles = rolesOf(tags ?? []);
    for (const role of roles) {
      const entry = found.get(role);
      if (!entry) continue;
      entry.count += quantity;
      entry.cards.push(oracleId);
    }
    if (hasType(card, "Land")) continue;
    if (!tags) untagged.push(oracleId);
    if (leads) continue;
    spells += quantity;
    manaValue += card.manaValue * quantity;
    if (cheapHelp(card, tags ?? [])) cheapHelpers += quantity;
  }
  const roles = [...found.values()].filter(({ count, goal }) => goal || count);
  const parts = (theme?.parts ?? []).map((part): PartCount => {
    const main = part.mainType && mainCreatureType(known);
    const fitting = part.mainType
      ? main
        ? main.cards
        : []
      : known.filter(({ card }) =>
          fitsPart(part, card, tagsOf.get(card.oracleId) ?? []),
        );
    return {
      name: main ? `${part.name} (${main.type})` : part.name,
      count: fitting.reduce((sum, { quantity }) => sum + quantity, 0),
      cards: fitting.map(({ card }) => card.oracleId),
      goal: part.goal,
    };
  });
  if (size < DECK_SIZE || spells === 0) return { parts, roles, untagged };
  // Bigger decks need more lands to draw them as often.
  const scale = size / DECK_SIZE;
  const most = Math.round(mostLands(manaValue / spells, cheapHelpers) * scale);
  return {
    parts,
    roles,
    untagged,
    suggestedLands: theme?.lands ?? { min: most - LAND_RANGE, max: most },
  };
}
