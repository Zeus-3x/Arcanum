import { hasCreatureType } from "../commander/card-facts.ts";
import type { RulesCard } from "../commander/types.ts";
import type { Goal, Role } from "./card-roles.ts";

/** The front of the card, which is what counts in a deck. */
const typeLine = (card: RulesCard) => card.faces[0]?.typeLine ?? "";
const hasWord = (card: RulesCard, ...wanted: string[]) =>
  wanted.some((word) => typeLine(card).split(" ").includes(word));

/**
 * "Whenever this or another creature dies", but not "when this dies" or only when an opponent's creature
 * does.
 */
const OTHER_DIES =
  /whenever (?![^.]*\bopponents?\b[^.]*\bdies?\b)[^.]*\b(another|a|an|one or more)\b[^.]*\bdies?\b/i;

const LAND_TRIGGER = /^landfall|\blands?\b[^.]*\benters?\b/i;
const GETS_BIGGER = /gets? \+|\+1\/\+1 counter|double[^.]* power/i;

const CARD_TESTS = {
  spell: (card: RulesCard) => hasWord(card, "Instant", "Sorcery"),
  gear: (card: RulesCard) => hasWord(card, "Equipment", "Aura"),
  bigCreature: (card: RulesCard) =>
    hasWord(card, "Creature") && card.manaValue >= 6,
  /** Colorless ones, such as Meteor Golem, fit any deck and reward nothing. */
  bigColoredCreature: (card: RulesCard) =>
    CARD_TESTS.bigCreature(card) &&
    /[WUBRG]/.test(card.faces[0]?.manaCost ?? ""),
  /** A creature that makes itself or others bigger when a land enters. */
  growsWithLands: (card: RulesCard) =>
    hasWord(card, "Creature") &&
    (card.faces[0]?.oracleText ?? "")
      .replace(/\([^()]*\)/g, "")
      .split("\n")
      .some((line) => LAND_TRIGGER.test(line) && GETS_BIGGER.test(line)),
  otherDies: (card: RulesCard) =>
    OTHER_DIES.test(card.faces.map((face) => face.oracleText).join("\n")),
};

/** Something a theme needs that is not already a role. */
export interface Part {
  name: string;
  goal: Goal;
  tags?: string[];
  /** The cards that do this best. A builder wants some of these among the rest. */
  best?: Pick<Part, "name" | "goal" | "tags" | "test">;
  test?: keyof typeof CARD_TESTS;
  /** Counts the most common creature type in the deck instead. */
  mainType?: true;
}

export interface Theme {
  name: string;
  summary: string;
  /** How it usually goes wrong. */
  weakness: string;
  /** The plan often stops without the commander. */
  needsCommander?: true;
  parts: Part[];
  /** Tags that further the plan when the commander has them too, though the theme does not need them. */
  supports?: string[];
  /** Used instead of the general goals. */
  goals: Partial<Record<Role, Goal>>;
  /** Used instead of the range from the deck's costs. */
  lands?: Goal;
}

const goal = (min: number, aim: number, max: number): Goal => ({
  min,
  aim,
  max,
});

/**
 * Starting points, not proven best. They come from official decks with each theme, the chance of drawing
 * the parts together, and judgment. Control, landfall and Voltron have the least evidence.
 */
export const THEMES = {
  aristocrats: {
    name: "Aristocrats",
    summary:
      "Sacrifice your own creatures for value while each death drains the table.",
    weakness:
      "graveyard hate, board wipes that exile, and having no sacrifice outlet when you need one",
    parts: [
      {
        name: "Creature sacrifice outlets",
        tags: ["sacrifice-outlet-creature"],
        best: {
          name: "Free sacrifice outlets",
          tags: ["free-sacrifice-outlet"],
          goal: goal(4, 6, 8),
        },
        goal: goal(7, 10, 17),
      },
      {
        name: "Death payoffs",
        tags: ["sacrifice-matters"],
        best: {
          name: "Cards that drain with each death",
          tags: ["blood-artist-ability"],
          goal: goal(4, 6, 8),
        },
        test: "otherDies",
        goal: goal(7, 10, 12),
      },
    ],
    goals: {
      token_maker: goal(8, 14, 19),
      ramp: goal(7, 9, 12),
      card_draw: goal(7, 8, 12),
      spot_removal: goal(6, 8, 12),
      sweeper: goal(1, 2, 4),
    },
  },
  control: {
    name: "Control",
    summary: "Answer the threats that matter, draw more cards, and win late.",
    weakness:
      "running out of cards after answering everyone, and having no way to end the game",
    parts: [
      {
        name: "Answers",
        tags: ["spot-removal", "sweeper", "counterspell"],
        goal: goal(18, 22, 26),
      },
    ],
    goals: {
      sweeper: goal(5, 7, 9),
      card_draw: goal(12, 16, 20),
      ramp: goal(8, 10, 13),
      finisher: goal(3, 4, 6),
    },
  },
  landfall: {
    name: "Landfall",
    summary: "Play extra lands and trigger rewards each time.",
    weakness:
      "running out of lands in hand, and extra lands without anything worth spending them on",
    parts: [
      {
        name: "Extra land drops and land ramp",
        tags: ["extra-land", "land-ramp"],
        goal: goal(12, 16, 20),
      },
      {
        name: "Landfall payoffs",
        tags: ["landfall"],
        best: {
          name: "Creatures that grow when lands enter",
          test: "growsWithLands",
          goal: goal(3, 5, 8),
        },
        goal: goal(7, 10, 15),
      },
      {
        // Without these, all the extra mana has nothing to do.
        name: "Cards worth having many lands for",
        tags: ["land-count-matters", "lands-in-graveyard-matter"],
        best: {
          name: "Cards that grow with your lands",
          tags: ["land-count-matters"],
          goal: goal(3, 5, 8),
        },
        test: "bigColoredCreature",
        goal: goal(7, 11, 16),
      },
    ],
    goals: {
      ramp: goal(10, 14, 20),
      card_draw: goal(8, 11, 15),
      spot_removal: goal(6, 9, 12),
      sweeper: goal(2, 3, 5),
    },
    lands: goal(38, 41, 43),
  },
  reanimator: {
    name: "Reanimator",
    summary:
      "Put large creatures into the graveyard and return them for far less mana.",
    weakness:
      "graveyard hate, and drawing the big creatures with no way to discard them",
    parts: [
      {
        name: "Graveyard fillers",
        tags: [
          "graveyard-fuel",
          "mill-self",
          "discard-outlet",
          "tutor-to-graveyard",
        ],
        goal: goal(10, 15, 26),
      },
      {
        name: "Reanimation",
        tags: ["reanimate-creature", "mass-reanimation"],
        goal: goal(7, 10, 13),
      },
      {
        name: "Creatures costing 6 or more",
        test: "bigCreature",
        goal: goal(6, 8, 10),
      },
    ],
    goals: {
      ramp: goal(7, 9, 12),
      card_draw: goal(6, 8, 12),
      spot_removal: goal(6, 8, 12),
      sweeper: goal(2, 3, 6),
    },
  },
  spellslinger: {
    name: "Spellslinger",
    summary: "Cast many instants and sorceries and get paid for each one.",
    weakness:
      "early creature attacks, and drawing spells with no payoff on the battlefield",
    needsCommander: true,
    parts: [
      {
        name: "Instants and sorceries",
        test: "spell",
        goal: goal(28, 34, 42),
      },
      {
        name: "Spell payoffs",
        tags: [
          "synergy-instant",
          "synergy-sorcery",
          "magecraft",
          "copy-spell",
          "prowess-like",
        ],
        goal: goal(8, 13, 21),
      },
    ],
    goals: {
      ramp: goal(6, 9, 14),
      card_draw: goal(10, 14, 18),
      spot_removal: goal(7, 10, 14),
      sweeper: goal(2, 4, 6),
    },
  },
  tokens: {
    name: "Tokens",
    summary: "Make many creatures, then make them all matter at once.",
    weakness:
      "an opponent's board wipe, and token makers without payoffs or the reverse",
    supports: ["attacking-matters"],
    parts: [
      {
        name: "Team payoffs",
        tags: ["anthem", "overrun", "synergy-token", "token-increaser"],
        best: {
          name: "Cards that double your tokens",
          tags: ["token-doubler"],
          goal: goal(1, 2, 4),
        },
        goal: goal(6, 9, 12),
      },
    ],
    goals: {
      token_maker: goal(12, 18, 27),
      ramp: goal(8, 10, 14),
      card_draw: goal(8, 10, 14),
      spot_removal: goal(6, 9, 12),
      sweeper: goal(1, 2, 4),
    },
  },
  typal: {
    name: "Typal (one creature type)",
    summary: "Play many creatures of one type and cards that reward it.",
    weakness: "board wipes, and weak creatures included only for their type",
    parts: [
      {
        name: "Creatures of your main type",
        mainType: true,
        goal: goal(24, 30, 41),
      },
      {
        name: "Typal payoffs",
        tags: ["typal-creature"],
        goal: goal(8, 14, 22),
      },
    ],
    goals: {
      ramp: goal(8, 10, 16),
      card_draw: goal(8, 10, 14),
      spot_removal: goal(6, 9, 12),
      sweeper: goal(1, 2, 5),
    },
  },
  voltron: {
    name: "Voltron",
    summary:
      "Build up one creature, usually the commander, and knock players out with it.",
    weakness: "removal in response to an aura, and forced sacrifice",
    needsCommander: true,
    supports: ["attacking-matters"],
    parts: [
      {
        name: "Auras and equipment",
        test: "gear",
        goal: goal(16, 22, 28),
      },
      { name: "Evasion", tags: ["gives-evasion"], goal: goal(4, 6, 8) },
    ],
    goals: {
      protection: goal(7, 9, 12),
      ramp: goal(9, 11, 14),
      card_draw: goal(8, 11, 14),
      spot_removal: goal(7, 10, 13),
      sweeper: goal(2, 4, 6),
    },
  },
} satisfies Record<string, Theme>;

export type ThemeId = keyof typeof THEMES;
export const THEME_IDS = Object.keys(THEMES) as [ThemeId, ...ThemeId[]];
export const isThemeId = (value: unknown): value is ThemeId =>
  typeof value === "string" && Object.hasOwn(THEMES, value);

export const THEME_TAGS: readonly string[] = Object.values<Theme>(
  THEMES,
).flatMap(({ parts }) => parts.flatMap(({ tags = [] }) => tags));

export const fitsPart = (
  { tags = [], test }: Part,
  card: RulesCard,
  cardTags: readonly string[],
) =>
  tags.some((tag) => cardTags.includes(tag)) ||
  (test !== undefined && CARD_TESTS[test](card));

/** The creature type on the most cards, and those cards. Changelings count for every type. */
export function mainCreatureType(
  list: readonly { card: RulesCard; quantity: number }[],
) {
  const creatures = list.filter(({ card }) => hasWord(card, "Creature"));
  const types = new Map<string, number>();
  for (const { card, quantity } of creatures)
    for (const type of new Set(
      (typeLine(card).split(" — ")[1] ?? "").split(" ").filter(Boolean),
    ))
      types.set(type, (types.get(type) ?? 0) + quantity);
  const [best] = [...types].sort(
    ([a, m], [b, n]) => n - m || a.localeCompare(b),
  );
  if (!best) return undefined;
  const [type] = best;
  return {
    type,
    cards: creatures.filter(({ card }) => hasCreatureType(card, type)),
  };
}
