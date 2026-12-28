import { hasCreatureType, hasType, subtypes } from "../commander/card-facts.ts";
import type { RulesCard } from "../commander/types.ts";
import type { ThemeId } from "./themes.ts";

/** Something a deck can be about. Some cards supply it and others reward it, and a deck wants both. */
interface Plan {
  /** Completes "rewards …" and "supplies …". */
  name: string;
  /** Tags of cards that are better the more of it there is. */
  rewards: string[];
  /** Tags of cards that make or do it. */
  supplies?: string[];
  /** Cards of these types supply it. */
  types?: string[];
}

const PLANS = {
  artifacts: {
    name: "artifacts",
    rewards: [
      "synergy-artifact",
      "artifact-count-matters",
      "affinity-for-artifacts",
    ],
    supplies: ["repeatable-artifact-tokens"],
    types: ["Artifact"],
  },
  enchantments: {
    name: "enchantments",
    rewards: ["synergy-enchantment"],
    supplies: ["repeatable-enchantment-tokens"],
    types: ["Enchantment"],
  },
  equipment: {
    name: "equipment",
    rewards: ["synergy-equipment"],
    types: ["Equipment"],
  },
  auras: { name: "auras", rewards: ["synergy-aura"], types: ["Aura"] },
  vehicles: {
    name: "vehicles",
    rewards: ["synergy-vehicle"],
    types: ["Vehicle"],
  },
  sagas: { name: "sagas", rewards: ["synergy-saga"], types: ["Saga"] },
  planeswalkers: {
    name: "planeswalkers",
    rewards: ["synergy-planeswalker"],
    types: ["Planeswalker"],
  },
  spells: {
    name: "instants and sorceries",
    rewards: [
      "synergy-instant",
      "synergy-sorcery",
      "magecraft",
      "prowess-like",
      "copy-spell",
      "second-spell-matters",
    ],
    types: ["Instant", "Sorcery"],
  },
  targeting: {
    name: "targeting your own creatures",
    rewards: ["heroic", "synergy-target"],
    supplies: ["combat-trick"],
    types: ["Aura"],
  },
  tokens: {
    name: "creature tokens",
    rewards: [
      "synergy-token",
      "synergy-token-creature",
      "token-increaser",
      "token-doubler",
      "creature-count-matters",
      "creaturefall",
      "overrun",
    ],
    supplies: ["repeatable-creature-tokens", "multiple-bodies"],
  },
  counters: {
    name: "+1/+1 counters",
    rewards: ["p1-p1-counters-matter", "counter-doubler", "counter-increaser"],
    supplies: ["gives-p1-p1-counters", "repeatable-proliferate"],
  },
  lifegain: {
    name: "gaining life",
    rewards: ["lifegain-matters", "your-life-total-matters"],
    supplies: ["repeatable-lifegain"],
  },
  lifePayment: {
    name: "losing or paying life",
    rewards: ["your-life-loss-matters"],
    supplies: ["life-payment", "life-for-cards"],
  },
  sacrifice: {
    name: "sacrificing creatures",
    rewards: [
      "sacrifice-matters",
      "your-sacrifice-matters",
      "blood-artist-ability",
      "morbid",
    ],
    supplies: ["sacrifice-outlet-creature", "sacrifice-outlet-universal"],
  },
  graveyard: {
    name: "filling your graveyard",
    rewards: [
      "cards-in-graveyard-matter",
      "synergy-graveyard-cast",
      "synergy-mill",
      "undergrowth",
      "gives-castable-from-graveyard",
      "reanimate-creature",
      "leaving-graveyard-matters",
    ],
    supplies: ["mill-self", "graveyard-fuel", "discard-outlet"],
  },
  lands: {
    name: "playing lands",
    rewards: ["landfall", "land-count-matters", "lands-in-graveyard-matter"],
    supplies: ["extra-land", "land-ramp", "recursion-land"],
  },
  discarding: {
    name: "discarding your own cards",
    rewards: ["self-discard-matters", "discarded-type-matters"],
    supplies: ["discard-outlet", "wheel"],
  },
  drawing: {
    name: "drawing extra cards",
    rewards: ["draw-matters", "second-draw-matters", "hand-size-matters"],
    supplies: ["repeatable-pure-draw", "wheel", "burst-draw"],
  },
  opponentsDiscard: {
    name: "making opponents discard",
    rewards: ["opponent-discard-matters"],
    supplies: ["hand-disruption", "discard", "wheel"],
  },
  opponentsMill: {
    name: "milling opponents",
    rewards: ["reanimate-from-opponent", "synergy-mill"],
    supplies: ["mill-opponent", "mill-any"],
  },
  damage: {
    name: "dealing damage without attacking",
    rewards: ["synergy-burn", "opponent-life-loss-matters"],
    supplies: ["pinger", "burn-player", "drain-life"],
  },
  attacking: {
    name: "attacking",
    rewards: ["attacking-matters", "saboteur", "gives-saboteur"],
    supplies: ["gives-evasion", "extra-combat-phase", "gives-haste"],
  },
  power: {
    name: "high power",
    rewards: ["power-matters", "ferocious", "scales-with-power"],
    supplies: ["power-doubler"],
  },
  toughness: {
    name: "high toughness",
    rewards: ["toughness-matters", "synergy-defender"],
  },
  blink: {
    name: "creatures entering again",
    rewards: ["trigger-doubler"],
    supplies: ["flicker-creature", "copy-creature"],
  },
  expensive: {
    name: "expensive spells",
    rewards: ["high-mana-value-matters", "cost-reducer", "free-cast-another"],
  },
  exile: {
    name: "casting cards from exile",
    rewards: ["synergy-exile-cast"],
    supplies: ["gives-castable-from-exile"],
  },
  theft: {
    name: "using other players' cards",
    rewards: ["synergy-theft"],
    supplies: ["theft-creature", "theft-cast", "nightveil-theft"],
  },
  treasures: {
    name: "treasures",
    rewards: ["synergy-treasure"],
    supplies: ["repeatable-treasures"],
  },
  food: {
    name: "food",
    rewards: ["synergy-food"],
    supplies: ["repeatable-food"],
  },
  clues: {
    name: "clues",
    rewards: ["synergy-clue"],
    supplies: ["repeatable-clues"],
  },
  legends: { name: "legendary cards", rewards: ["synergy-legendary"] },
  flying: { name: "flying creatures", rewards: ["synergy-flying"] },
  poison: {
    name: "poison counters",
    rewards: ["synergy-poison"],
    supplies: ["poison-mechanics", "repeatable-proliferate"],
  },
  energy: { name: "energy", rewards: [], supplies: ["energy-generator"] },
  dice: {
    name: "rolling dice",
    rewards: ["synergy-dice"],
    supplies: ["dice-roll"],
  },
  coins: {
    name: "flipping coins",
    rewards: ["coin-flips-matter"],
    supplies: ["coin-flip"],
  },
} satisfies Record<string, Plan>;

/** Tags of commanders that a theme can be built around, and of those that only help. */
const LEADS: Record<ThemeId, { best: string[]; helps: string[] }> = {
  aristocrats: {
    best: [
      "sacrifice-matters",
      "your-sacrifice-matters",
      "blood-artist-ability",
    ],
    helps: ["sacrifice-outlet-creature", "morbid", "free-sacrifice-outlet"],
  },
  control: {
    best: ["repeatable-removal", "counterspell"],
    helps: ["repeatable-pure-draw", "sweeper", "tapper"],
  },
  landfall: {
    best: ["landfall", "land-count-matters", "lands-in-graveyard-matter"],
    helps: ["extra-land", "land-ramp", "recursion-land"],
  },
  reanimator: {
    best: ["reanimate-creature", "mass-reanimation"],
    helps: ["mill-self", "graveyard-fuel", "discard-outlet"],
  },
  spellslinger: {
    best: ["synergy-instant", "synergy-sorcery", "magecraft"],
    helps: ["copy-spell", "prowess-like", "second-spell-matters"],
  },
  tokens: {
    best: ["synergy-token", "token-doubler", "token-increaser", "overrun"],
    helps: ["repeatable-creature-tokens", "creature-count-matters", "anthem"],
  },
  typal: {
    best: ["typal-creature"],
    helps: ["anthem", "cost-reducer-creature"],
  },
  voltron: {
    best: ["synergy-equipment", "synergy-aura", "power-matters-self"],
    helps: [
      "gains-double-strike",
      "protects-self",
      "gains-p1-p1-counters",
      "attacking-matters-self",
      "saboteur",
    ],
  },
};
/** Every tag used here. */
export const PLAN_TAGS: readonly string[] = [
  ...Object.values<Plan>(PLANS).flatMap(({ rewards, supplies = [] }) => [
    ...rewards,
    ...supplies,
  ]),
  ...Object.values(LEADS).flatMap(({ best, helps }) => [...best, ...helps]),
];

const typePlan = (type: string) =>
  `${type.toLowerCase().replace(/(^|[ -])(.)/g, (_, gap, letter) => (gap ? " " : "") + letter.toUpperCase())} creatures`;

/** Whether a plan is about one creature type. */
export const isTypePlan = (plan: string) =>
  plan.endsWith(" creatures") &&
  !Object.values<Plan>(PLANS).some(({ name }) => name === plan);

export interface Side {
  rewards: boolean;
  supplies: boolean;
}

/** What a card is about, by the name of each plan. A creature type is a plan too, such as "Goblin creatures". */
export function plansOf(
  card: RulesCard,
  tags: readonly string[],
): Map<string, Side> {
  const has = new Set(tags);
  const found = new Map<string, Side>();
  for (const {
    name,
    rewards,
    supplies = [],
    types = [],
  } of Object.values<Plan>(PLANS)) {
    const side = {
      rewards: rewards.some((tag) => has.has(tag)),
      supplies:
        supplies.some((tag) => has.has(tag)) ||
        types.some((type) => hasType(card, type)),
    };
    if (side.rewards || side.supplies) found.set(name, side);
  }
  for (const tag of tags) {
    const type = /^typal-(?!creature$|coupling$)(.+)$/.exec(tag)?.[1];
    if (type) found.set(typePlan(type), { rewards: true, supplies: false });
  }
  if (hasType(card, "Creature"))
    for (const type of subtypes(card)) {
      const key = typePlan(type);
      found.set(key, {
        rewards: found.get(key)?.rewards ?? false,
        supplies: hasCreatureType(card, type),
      });
    }
  return found;
}

/** How well a commander with these tags can lead a theme, from 0 to 1. */
export function themeFit(theme: ThemeId, tags: ReadonlySet<string>): number {
  const { best, helps } = LEADS[theme];
  const hits = (list: string[]) => list.filter((tag) => tags.has(tag)).length;
  const main = hits(best);
  const help = hits(helps);
  return main > 0
    ? 0.7 + 0.1 * Math.min(3, main - 1 + help)
    : help > 1
      ? 0.4
      : help * 0.2;
}
