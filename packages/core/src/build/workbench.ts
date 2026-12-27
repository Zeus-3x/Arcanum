import {
  type Goal,
  ROLE_GOALS,
  roleGoals,
  rolesOf,
} from "../analysis/card-roles.ts";
import {
  isStrayPayoff,
  isThreat,
  stopsAllGraveyards,
} from "../analysis/problems.ts";
import { fitsPart, THEMES, type Theme } from "../analysis/themes.ts";
import type { BuildLimits, CardSupply } from "../build-request.ts";
import {
  deckFaces,
  hasCreatureType,
  hasType,
  isBasicLand,
  isMeldResult,
  subtypes,
} from "../commander/card-facts.ts";
import { checkCompanionRule } from "../commander/companions.ts";
import {
  BRACKETS,
  COMPANIONS,
  DECK_SIZE,
  GAME_CHANGERS,
} from "../commander/config.ts";
import type { Color, CommanderDeck, RulesCard } from "../commander/types.ts";
import { validateCommanderDeck } from "../commander/validate.ts";
import type { CardConstraint } from "../constraints.ts";
import {
  basicsFor,
  colorsExpected,
  dualValue,
  landDrawbacks,
  landTypesWanted,
  mostDuals,
} from "./build-lands.ts";

/** A legal card the builder may add. */
export interface Candidate {
  card: RulesCard;
  tags: readonly string[];
  /** How many sets it was printed in. Cards worth reprinting tend to be good. */
  sets: number;
  /** How many of those are Commander products. */
  commanderSets: number;
}

export interface BuildInput {
  /** What is already there. Every card in it stays. */
  deck: CommanderDeck;
  constraints: readonly CardConstraint[];
  limits: BuildLimits;
  /** The cards in the deck and constraints. */
  cards: ReadonlyMap<string, RulesCard>;
  tagsOf: ReadonlyMap<string, readonly string[]>;
  /** Cards that fit the commander's colors, basic lands included. */
  candidates: readonly Candidate[];
  supply: CardSupply;
  /** Pairs of cards that are a combo by themselves, by Oracle ID. */
  twoCardCombos?: readonly (readonly [string, string])[];
  /** Combos to build around in the brackets that allow it. Those that do not win are ignored. */
  combos?: readonly WinningCombo[];
}

/** A combo of two cards, or three if one is the commander. */
export interface WinningCombo {
  id: string;
  /** Oracle IDs. */
  cards: string[];
  results: string[];
  /** Mana it takes, in symbols and sometimes words. */
  mana: string;
  /** One condition per line. */
  prerequisites: string;
}

/** Why the builder added a card, as facts from the moment it was chosen. */
export type BuildReason =
  /** Something the deck was short of. `goal` is a role, "threat", or the name of a part of the theme. */
  | { kind: "need"; goal: string; had: number; aim: number }
  /** Scryfall tags the card shares with a commander. */
  | { kind: "commander"; tags: string[] }
  | { kind: "printed"; sets: number }
  /** A piece of the combo that the deck is built around. `with` are the names of the others. */
  | { kind: "combo"; with: string[]; result: string }
  | { kind: "locked" | "preferred" | "owned" }
  | { kind: "land"; colors: Color[] }
  | { kind: "basic_land" }
  /** Nothing in particular was missing. It scored best of what was left. */
  | { kind: "best_left" };

/** A nonland card with everything about its score that does not change while building. */
export interface Spell {
  card: RulesCard;
  id: string;
  score: number;
  /** Mana it usually takes, which is less than printed for cards with a free way to cast them. */
  cost: number;
  /** Tags it shares with a commander. */
  shared: string[];
  sets: number;
  /** Indexes of the goals it helps with. */
  fastMana: boolean;
  /** Tags of cards it needs, if nothing suggests that the deck has them, and what it loses for that. */
  lacks: string[];
  lacksCost: number;
  /** What it loses for rewarding a plan that is not the theme. */
  strayCost: number;
  /** What its price takes off the score. A card already in the deck should not lose points for that. */
  priceCost: number;
  fits: number[];
  used: boolean;
}

/** Weights are starting values, tuned by reading decks built for the test requests. */
const WEIGHTS = {
  quality: 3,
  synergy: 1.2,
  preferred: 5,
  owned: 0.3,
  /** Per extra symbol of one color, per extra color in the deck. */
  strictColors: 0.15,
  price: 0.25,
  drawback: 0.35,
  wrongSupport: 2.5,
  /** A payoff for a plan this deck does not have. */
  strayPayoff: 1.5,
  /** It does nothing the deck asks for and has no link to a commander. */
  noJob: 0.8,
  /** Sol Ring earns its place even when the deck already has all the ramp it wants. */
  fastMana: 1.5,
};
/** How much a theme part counts for a card that already does something needed more. */
const PART_AS_WELL = 0.6;
/** A single card may use this many times an even share of the money left. */
export const PRICE_SHARE = 4;
/** Without a chosen bracket, picks stay within this one's guidelines. */
const DEFAULT_BRACKET = 3;
const THREATS: Goal = { min: 16, aim: 24, max: 40 };
/** Fast decks win with a few cards they can find, so they need fewer. */
const FAST_THREATS: Goal = { min: 14, aim: 16, max: 28 };

/** How much speed matters. Starting values, tuned by reading decks. */
interface Pace {
  /** Per mana over 2. */
  cost: number;
  /** Extra per mana over 3 while the deck is already expensive. */
  costWhenHigh: number;
  /** The average mana value from which a deck is expensive. */
  high: number;
  /** For a land that always enters tapped, beside what every deck loses. */
  tapped: number;
  fast: boolean;
  /** For choosing a combo: how much good cards count, and what each mana takes off. */
  combo: { quality: number; mana: number };
}
const NORMAL: Pace = {
  cost: 0.12,
  costWhenHigh: 0.25,
  high: 3.3,
  tapped: 0,
  fast: false,
  combo: { quality: 1, mana: 0.2 },
};
const PACES: Record<number, Pace> = {
  4: {
    cost: 0.25,
    costWhenHigh: 0.35,
    high: 2.6,

    tapped: 0.5,
    fast: true,
    combo: { quality: 1, mana: 0.2 },
  },
  5: {
    cost: 0.35,
    costWhenHigh: 0.5,
    high: 2.1,
    tapped: 1,
    fast: true,
    combo: { quality: 0.6, mana: 0.5 },
  },
};
/** Mana to add for cards that cost more than their mana value. */
const HIDDEN_COST = 3;
/** Lands that make two mana at once, in a fast deck. As good as a land with two colors. */
const SOL_LAND = 1.2;
/** What keeps one from working early, or for every card. */
const SOL_LAND_LIMITS =
  /^(?:tapland|restricted-mana|land-count-matters|opponent-life-loss-matters|sacrifice-self|high-mana-value-matters)$/;
const COUNTERSPELLS: Goal = { min: 5, aim: 8, max: 12 };
const PROTECTION: Goal = { min: 3, aim: 5, max: 9 };
/** From this many sets on, reprints are worth giving as a reason. */
const OFTEN_PRINTED = 10;

/**
 * Tags that say what a commander cares about. The rest describe names, cycles or card styles, or a cost like
 * giving up a land. "name-matters" and "lands-matter" are left out, as each covers hundreds of unrelated cards.
 */
export const MEANINGFUL =
  /(?<!^(?:name|lands))-matters?$|^synergy-|^typal-(?!creature$)|landfall|^reanimate|^sacrifice-outlet-(?:creature|artifact|universal)$|repeatable-creature-tokens|cast-trigger-you|blood-artist|lifegain|mill|flicker/;
/**
 * Outside the chosen theme, only a link that at most about 1 in 65 cards share counts. Hundreds of cards gain
 * life or fill the graveyard, so one small ability of the commander would outweigh the theme.
 */
const RARE_LINK = Math.log(65);
/** Cards that do little unless the rest of the deck plays along. */
const NEEDS_SUPPORT =
  /^synergy-(?!instant$|sorcery$|token|creature$)|^typal-(?!creature$)/;
/** Support that every Commander deck has. */
const ALWAYS_SUPPORTED = ["synergy-commander", "synergy-color-share"];
const DRAWBACKS = ["drawback", "group-hug", "symmetrical"];

/** A cheap artifact that makes more mana than it costs. */
const isFastMana = (card: RulesCard, tags: readonly string[]) =>
  card.manaValue <= 2 &&
  ["mana-rock", "full-refund", "adds-multiple-mana"].every((tag) =>
    tags.includes(tag),
  );

/** Costs nothing and makes mana, like Chrome Mox. Fast decks give up a card for that, but not a whole hand. */
const isFreeMana = (card: RulesCard, tags: readonly string[]) =>
  card.faces[0]?.manaCost === "{0}" &&
  tags.includes("manaless-value") &&
  (tags.includes("mana-rock") || tags.includes("mana-egg")) &&
  !tags.includes("ditch-hand");

/** It takes more mana or time than its mana value says, like suspended cards and those with X. */
const costsMore = (card: RulesCard, tags: readonly string[]) =>
  card.faces[0]?.manaCost.includes("{X}") ||
  tags.includes("more-expensive-than-mv") ||
  tags.includes("spell-with-no-casting-cost");

export const isLand = (card: RulesCard) => hasType(card, "Land");
const text = (card: RulesCard) =>
  card.faces.map((face) => face.oracleText).join("\n");

/** Newer cards have had little time to be reprinted, so their price shows whether players want them. */
const NEW_YEARS = 3;
/** Older cards count from a higher price, as reprints already say much about them. */
const DEMAND = {
  new: { base: 0.18, perPrice: 0.12, most: 0.5 },
  old: { base: -0.1, perPrice: 0.2, most: 0.75 },
};
/** Cards this old with this few printings are dear because few exist, not because decks want them. */
const SCARCE = { before: "2003-07-28", sets: 4 };
/** Wizards lists the Game Changers for being unusually strong. */
const GAME_CHANGER_QUALITY = 0.9;
/** The other kinds, like combo pieces and tutors, are only as good as what the deck does with them. */
const STRONG_ALONE = new Set(["disruption", "resource_advantage"]);
/** A fast deck has cards worth finding, and uses early mana well. */
const isStrongIfFast = (kind: string, tags: readonly string[]) =>
  (kind === "permanent_fast_mana" && !tags.includes("ditch-hand")) ||
  // Some only find a card by exiling the library, or put it in the graveyard.
  (kind === "tutors" && FINDS_A_CARD.some((tag) => tags.includes(tag)));
const FINDS_A_CARD = ["tutor-to-hand", "tutor-to-top", "tutor-to-battlefield"];
/** Even on a small budget, prices up to about this hardly count. In cents. */
const CHEAP = 500;
/** From here on even a player without a budget would rather have a cheaper card. In cents. */
const DEAR = 5000;
/** From 0 to about 1. Only a hint, since a card printed once may be just as good. */
const qualityOf = (
  { card, tags, sets, commanderSets }: Candidate,
  newSince: string,
  usd: number,
  fast: boolean,
) => {
  const reprints =
    (Math.log(1 + sets) + Math.log(1 + commanderSets)) / Math.log(41 * 21);
  const released = card.releasedAt ?? "";
  const { base, perPrice, most } =
    released < newSince ? DEMAND.old : DEMAND.new;
  const scarce = released < SCARCE.before && sets <= SCARCE.sets;
  const kind = GAME_CHANGERS.get(card.oracleId) ?? "";
  return Math.max(
    reprints,
    scarce ? 0 : Math.min(most, base + perPrice * Math.log(1 + usd)),
    STRONG_ALONE.has(kind) || (fast && isStrongIfFast(kind, tags))
      ? GAME_CHANGER_QUALITY
      : 0,
  );
};
/** Counted from the newest card, not from today, so the same card data gives the same deck. */
function newCardsSince(candidates: readonly Candidate[]): string {
  const newest = candidates.reduce(
    (latest, { card }) =>
      card.releasedAt && card.releasedAt > latest ? card.releasedAt : latest,
    "",
  );
  return `${Number(newest.slice(0, 4)) - NEW_YEARS}${newest.slice(4)}`;
}

/** Past its aim, a theme can still use a few more cards, and a role only takes up space. */
const needFor = ({ min, aim, max }: Goal, count: number, part = false) =>
  count < min
    ? 1.5
    : count < aim
      ? 1.5 - (0.9 * (count - min + 1)) / (aim - min + 1)
      : count < max
        ? part
          ? 0.4
          : -0.25
        : part
          ? Math.max(-0.8, -0.15 * (count - max + 1))
          : -0.8 - 0.3 * (count - max);

const isExpensive = (manaValue: number, spells: number, high: number) =>
  spells > 0 && manaValue / spells > high;

/** How many rules the deck breaks. */
export const countErrors = (
  deck: CommanderDeck,
  cards: ReadonlyMap<string, RulesCard>,
) =>
  validateCommanderDeck(deck, cards).issues.filter(
    ({ severity }) => severity === "error",
  ).length;

/** Every card the input knows, and its tags. */
export function indexCards(input: BuildInput) {
  const cards = new Map(input.cards);
  const tagsOf = new Map(input.tagsOf);
  for (const { card, tags } of input.candidates) {
    cards.set(card.oracleId, card);
    tagsOf.set(card.oracleId, tags);
  }
  return { cards, tagsOf };
}

/**
 * What the deck needs and which cards may be added to it, scored. Building and swapping share this, so
 * they follow the same limits and preferences. `start` is the main deck, with copies by Oracle ID.
 */
export function openWorkbench(
  input: BuildInput,
  start: ReadonlyMap<string, number>,
  /** Cards of `start` to score too, as if they could be added. */
  scored: ReadonlySet<string> = new Set(),
) {
  const { deck, constraints, limits, supply } = input;
  const { cards, tagsOf } = indexCards(input);
  const companion = deck.companion ? cards.get(deck.companion) : undefined;
  const { colorIdentity: identity } = validateCommanderDeck(
    { ...deck, cards: [] },
    cards,
  );
  const commanders = deck.commanders.flatMap((id) => cards.get(id) ?? []);
  const excluded = new Set(
    constraints.filter(({ kind }) => kind === "exclude").map((c) => c.oracleId),
  );
  const preferred = new Set(
    constraints.filter(({ kind }) => kind === "prefer").map((c) => c.oracleId),
  );
  const { owned, usd } = supply;
  const own = (id: string) => (owned?.get(id) ?? 0) > 0;

  // A deck's cards must share a type for Umori. Creature is the easiest one to build with.
  const sharedType =
    COMPANIONS.get(deck.companion ?? "")?.rule === "shared_card_type"
      ? ["Creature", "Artifact", "Enchantment", "Instant", "Sorcery"].find(
          (type) =>
            [...commanders, ...known(start, cards).map(({ card }) => card)]
              .filter((card) => !isLand(card))
              .every((card) => hasType(card, type)),
        )
      : undefined;
  const allowed = input.candidates
    .filter(({ card }) => {
      const id = card.oracleId;
      if (excluded.has(id) || isMeldResult(card)) return false;
      if (isBasicLand(card)) return true;
      if (scored.has(id)) return true;
      if (start.has(id) || deck.commanders.includes(id)) return false;
      if (id === deck.companion) return false;
      if (limits.ownedOnly && !own(id)) return false;
      if (limits.budgetUsd !== undefined && !own(id) && !usd.has(id))
        return false;
      if (sharedType && !isLand(card) && !hasType(card, sharedType))
        return false;
      return !companion || fitsCompanion(companion, card);
    })
    .sort((a, b) => (a.card.oracleId < b.card.oracleId ? -1 : 1));

  const cents = (id: string) =>
    own(id) ? 0 : Math.round((usd.get(id) ?? 0) * 100);
  const money =
    limits.budgetUsd === undefined
      ? Number.POSITIVE_INFINITY
      : Math.round(limits.budgetUsd * 100) -
        [...deck.commanders.map((id) => [id, 1] as const), ...start].reduce(
          (total, [id, copies]) => {
            const card = cards.get(id);
            if (card && isBasicLand(card)) return total;
            const buying = Math.max(0, copies - (owned?.get(id) ?? 0));
            return total + buying * Math.round((usd.get(id) ?? 0) * 100);
          },
          deck.companion ? cents(deck.companion) : 0,
        );
  // A bigger budget is there to be used, so a price only counts against a card if it is high for the budget.
  const evenShare = money / Math.max(1, DECK_SIZE - sum(start.values()));
  const highPrice = Math.min(DEAR, Math.max(CHEAP, evenShare * PRICE_SHARE));
  const priceCostOf = (id: string) =>
    WEIGHTS.price * Math.log(1 + cents(id) / highPrice);
  const theme: Theme | undefined = deck.theme && THEMES[deck.theme];
  const leaderTags = new Set(
    deck.commanders.flatMap((id) => tagsOf.get(id) ?? []),
  );
  const providers = new Map<string, number>();
  for (const id of start.keys())
    for (const tag of new Set(tagsOf.get(id)))
      providers.set(tag, (providers.get(tag) ?? 0) + 1);
  const supported = new Set([...ALWAYS_SUPPORTED, ...leaderTags]);
  // A card cannot support itself.
  const hasSupport = (tag: string, id: string) =>
    supported.has(tag) || (providers.get(tag) ?? 0) > (start.has(id) ? 1 : 0);
  const mainType = theme?.parts.some((part) => part.mainType)
    ? chooseType(commanders, known(start, cards), allowed, leaderTags)
    : undefined;
  if (mainType) supported.add(`typal-${mainType.toLowerCase()}`);

  const pace = PACES[limits.bracket ?? DEFAULT_BRACKET] ?? NORMAL;
  const goals = buildGoals(theme, mainType, identity, limits.bracket);
  const newSince = newCardsSince(input.candidates);
  const useBracket = BRACKETS.find(
    ({ number }) => number === (limits.bracket ?? DEFAULT_BRACKET),
  );
  const changers = { all: 0, fastMana: 0 };
  const partners = new Map<string, Set<string>>();
  if (!useBracket?.allows_intentional_two_card_combos || limits.noCombos)
    for (const [a, b] of input.twoCardCombos ?? []) {
      partners.set(a, (partners.get(a) ?? new Set()).add(b));
      partners.set(b, (partners.get(b) ?? new Set()).add(a));
    }
  /** Whether the two together are a combo that the bracket leaves out. */
  const isBarredPair = (a: string, b: string) =>
    partners.get(a)?.has(b) ?? false;
  const present = new Set<string>();
  const noteCard = (id: string) => {
    present.add(id);
    if (!GAME_CHANGERS.has(id)) return;
    changers.all++;
    if (GAME_CHANGERS.get(id) === "permanent_fast_mana") changers.fastMana++;
  };
  for (const id of [
    ...deck.commanders,
    ...(deck.companion ? [deck.companion] : []),
    ...start.keys(),
  ])
    noteCard(id);
  const fitsBracket = (
    id: string,
    /** Cards to be added at the same time. */
    alongside: readonly string[] = [],
  ) => {
    for (const other of partners.get(id) ?? [])
      if (present.has(other)) return false;
    const kind = GAME_CHANGERS.get(id);
    if (!kind || !useBracket) return true;
    const others = alongside.flatMap((each) => GAME_CHANGERS.get(each) ?? []);
    const { max_game_changers: most, max_permanent_fast_mana_game_changers } =
      useBracket;
    return (
      (most === null || changers.all + others.length < most) &&
      (kind !== "permanent_fast_mana" ||
        max_permanent_fast_mana_game_changers === null ||
        changers.fastMana +
          others.filter((each) => each === "permanent_fast_mana").length <
          max_permanent_fast_mana_game_changers)
    );
  };

  const frequency = new Map<string, number>();
  for (const { tags } of allowed)
    for (const tag of tags) frequency.set(tag, (frequency.get(tag) ?? 0) + 1);
  const linked = [...leaderTags].filter((tag) => MEANINGFUL.test(tag));
  const rarity = (tag: string) =>
    Math.log((allowed.length + 1) / (1 + (frequency.get(tag) ?? 0)));

  const spells = allowed
    .filter(({ card, tags }) => {
      if (isLand(card) || stopsAllGraveyards(card)) return false;
      // Only a colorless deck has enough lands for this.
      if (
        identity.length > 0 &&
        deckFaces(card).some(({ manaCost }) => manaCost.includes("{C}"))
      )
        return false;
      if (
        !useBracket?.allows_mass_land_denial &&
        tags.includes("mass-land-denial")
      )
        return false;
      return (
        useBracket?.allows_intent_for_multiple_extra_turns ||
        !tags.includes("extra-turn")
      );
    })
    .map((candidate): Spell => {
      const { card, tags } = candidate;
      const id = card.oracleId;
      const fastMana =
        isFastMana(card, tags) || (pace.fast && isFreeMana(card, tags));
      const cost = !pace.fast
        ? card.manaValue
        : costsMore(card, tags)
          ? card.manaValue + HIDDEN_COST
          : tags.includes("manaless-value")
            ? Math.min(1, card.manaValue)
            : card.manaValue;
      const fits = goals.flatMap((goal, index) =>
        goal.fits(card, tags) ? [index] : [],
      );
      // A card the theme asks for has its support, except that a creature type is never a given.
      const inTheme = fits.some((index) => goals[index]?.part);
      const helpsTheme =
        inTheme || fits.some((index) => goals[index]?.themeRole);
      const shared = linked.filter(
        (tag) =>
          tags.includes(tag) &&
          (!theme ||
            helpsTheme ||
            theme.supports?.includes(tag) ||
            rarity(tag) >= RARE_LINK),
      );
      const synergy = Math.min(
        1.5,
        shared.reduce((total, tag) => total + rarity(tag), 0) / 5,
      );
      const needs = tags.filter(
        (tag) =>
          NEEDS_SUPPORT.test(tag) &&
          !(tag.startsWith("typal-")
            ? makesType(card, tag.slice("typal-".length))
            : inTheme),
      );
      const strict = deckFaces(card).reduce((most, { manaCost }) => {
        const counts = [..."WUBRG"].map(
          (color) => manaCost.split(`{${color}}`).length - 1,
        );
        return Math.max(most, ...counts);
      }, 0);
      const unsupported =
        needs.length > 0 && !needs.some((tag) => hasSupport(tag, id));
      const lacksCost = unsupported ? WEIGHTS.wrongSupport : 0;
      const strayCost = isStrayPayoff(card, tags, deck.theme)
        ? WEIGHTS.strayPayoff
        : 0;
      const priceCost = priceCostOf(id);
      const score =
        WEIGHTS.quality *
          qualityOf(candidate, newSince, usd.get(id) ?? 0, pace.fast) +
        WEIGHTS.synergy * synergy +
        (preferred.has(id) ? WEIGHTS.preferred : 0) +
        (fastMana ? WEIGHTS.fastMana : 0) +
        (owned && own(id) ? WEIGHTS.owned : 0) -
        pace.cost * Math.max(0, cost - 2) -
        WEIGHTS.strictColors * Math.max(0, strict - 1) * (identity.length - 1) -
        priceCost -
        (DRAWBACKS.some((tag) => tags.includes(tag)) ? WEIGHTS.drawback : 0) -
        lacksCost -
        strayCost -
        (fits.length === 0 && shared.length === 0 ? WEIGHTS.noJob : 0);
      return {
        card,
        id,
        score,
        cost,
        shared,
        sets: candidate.sets,
        fits,
        fastMana,
        lacks: unsupported ? needs : [],
        lacksCost,
        strayCost,
        priceCost,
        used: false,
      };
    });

  // Everything already in the deck counts towards the goals.
  const counts = goals.map(() => 0);
  const startSpells = known(start, cards).filter(({ card }) => !isLand(card));
  for (const { card, quantity } of [
    ...commanders.map((card) => ({ card, quantity: 1 })),
    ...startSpells,
  ])
    goals.forEach((goal, index) => {
      if (goal.fits(card, tagsOf.get(card.oracleId) ?? []))
        counts[index] = (counts[index] ?? 0) + quantity;
    });

  const spellCount = sum(startSpells.map(({ quantity }) => quantity));
  const manaValue = sum(
    startSpells.map(({ card, quantity }) => card.manaValue * quantity),
  );

  const wantedLands = landTypesWanted(commanders);
  const landCards = allowed.filter(({ card }) => isLand(card));
  const basics = basicsFor(
    landCards.map(({ card }) => card),
    identity,
  );

  /** Reasons that hold for spells and lands alike. */
  const generalReasons = (id: string, sets: number): BuildReason[] => [
    ...(preferred.has(id) ? [{ kind: "preferred" as const }] : []),
    ...(owned && own(id) ? [{ kind: "owned" as const }] : []),
    ...(sets >= OFTEN_PRINTED ? [{ kind: "printed" as const, sets }] : []),
  ];

  return {
    identity,
    commanders,
    tagsOf,
    theme,
    goals,
    counts,
    spells,
    basics,
    startSpells,
    landCards,
    wantedLands,
    /** Whether to build around a combo. */
    comboPace: pace.combo,
    wantsCombo: pace.fast && !limits.noCombos,
    /** Whether the deck's cards cost a lot on average. */
    expensive: isExpensive(manaValue, spellCount, pace.high),
    isExpensive: (manaValue: number, spells: number) =>
      isExpensive(manaValue, spells, pace.high),
    /** The most lands to add that are not basic. */
    mostSpecialLands: Math.max(mostDuals(identity), pace.fast ? 3 : 0),
    /** Cents left of the budget. Infinite without one. */
    money,
    cents,
    fitsBracket,
    /** Call this for each card added, so that `fitsBracket` knows of it. */
    noteCard,
    isBarredPair,
    /** How much each goal wants another card now, or would without a card that fits the goals in `without`. */
    needs: (without: readonly number[] = []) =>
      goals.map(
        ({ goal, weight, part }, index) =>
          weight *
          needFor(
            goal,
            (counts[index] ?? 0) - (without.includes(index) ? 1 : 0),
            part,
          ),
      ),
    scoreNow: (spell: Spell, needs: readonly number[], expensive: boolean) =>
      spell.score +
      // Mana that pays for itself is never too much ramp.
      Math.max(
        spell.fastMana ? 0 : Number.NEGATIVE_INFINITY,
        roleValue(spell.fits, needs, goals),
      ) -
      (expensive ? pace.costWhenHigh * Math.max(0, spell.cost - 3) : 0),
    /** Lands that make several of the deck's colors, best first. */
    rankLands: (shares: ReadonlyMap<Color, number>) =>
      landCards
        .filter(
          ({ card, tags }) =>
            !isBasicLand(card) && !tags.includes("mass-land-denial"),
        )
        .flatMap((candidate) => {
          const { card, sets, tags } = candidate;
          const colors = colorsExpected(card, identity, basics, shares);
          const value =
            pace.fast &&
            tags.includes("sol-land") &&
            !tags.some((tag) => SOL_LAND_LIMITS.test(tag))
              ? SOL_LAND
              : dualValue(
                  card,
                  colors,
                  shares,
                  wantedLands.some((type) => hasType(card, type)),
                );
          const id = card.oracleId;
          if (value === undefined) return [];
          const score =
            value +
            qualityOf(candidate, newSince, usd.get(id) ?? 0, pace.fast) -
            (landDrawbacks(card).slow === "always" ? pace.tapped : 0) +
            (preferred.has(id) ? WEIGHTS.preferred : 0) +
            (owned && own(id) ? WEIGHTS.owned : 0) -
            priceCostOf(id);
          return [{ id, card, colors, sets, score }];
        })
        .sort((a, b) => b.score - a.score),
    generalReasons,
    /** Why this card is worth adding now, the strongest need first. */
    reasonsFor: (spell: Spell, needs: readonly number[]): BuildReason[] => {
      const why: BuildReason[] = [
        ...[...spell.fits]
          .sort((a, b) => (needs[b] ?? 0) - (needs[a] ?? 0))
          .flatMap((index) => {
            const entry = goals[index];
            const had = counts[index] ?? 0;
            return entry && had < entry.goal.aim
              ? [
                  {
                    kind: "need" as const,
                    goal: entry.label,
                    had,
                    aim: entry.goal.aim,
                  },
                ]
              : [];
          }),
        ...(spell.shared.length > 0
          ? [{ kind: "commander" as const, tags: spell.shared }]
          : []),
      ];
      return [
        ...(why.length > 0 ? why : [{ kind: "best_left" as const }]),
        ...generalReasons(spell.id, spell.sets),
      ];
    },
  };
}

export const sum = (numbers: Iterable<number>) => {
  let total = 0;
  for (const n of numbers) total += n;
  return total;
};

export const known = (
  copies: ReadonlyMap<string, number>,
  cards: ReadonlyMap<string, RulesCard>,
) =>
  [...copies].flatMap(([id, quantity]) => {
    const card = cards.get(id);
    return card ? [{ card, quantity }] : [];
  });

/** Judges one card alone. Conditions about the whole deck are handled before this. */
function fitsCompanion(companion: RulesCard, card: RulesCard): boolean {
  const { rule } = COMPANIONS.get(companion.oracleId) ?? {};
  if (rule === "twenty_extra_cards" || rule === "shared_card_type") return true;
  const result = checkCompanionRule(companion, [card], DECK_SIZE);
  return (
    !result ||
    (result.failing !== "deck" &&
      result.failing.length === 0 &&
      result.unclear.length === 0)
  );
}

interface BuildGoal {
  label: string;
  /** It is a part of the theme, not a role any deck needs. */
  part?: true;
  /** A role that only this theme asks for, like making tokens. */
  themeRole?: true;
  goal: Goal;
  weight: number;
  fits: (card: RulesCard, tags: readonly string[]) => boolean;
}

/** What the theme wants, beside enough ways to win and, if it leans on the commander, protection. */
function buildGoals(
  theme: Theme | undefined,
  mainType: string | undefined,
  identity: readonly Color[],
  bracket: number | undefined,
): BuildGoal[] {
  const roles = Object.entries({
    ...(theme?.needsCommander && { protection: PROTECTION }),
    // Only blue has enough counterspells, so the theme itself cannot ask for them.
    ...(theme === THEMES.control &&
      identity.includes("U") && { stack_interaction: COUNTERSPELLS }),
    ...roleGoals(theme, bracket, identity.includes("U")),
  });
  const themeOnly = (role: string) =>
    !(role in ROLE_GOALS) &&
    (role in (theme?.goals ?? {}) || role === "protection");
  return [
    ...(theme?.parts ?? []).flatMap((part): BuildGoal[] => {
      const { best } = part;
      if (!best) return [];
      return [
        {
          label: best.name,
          part: true,
          goal: best.goal,
          weight: 1.3,
          fits: (card, tags) =>
            fitsPart(best, card, tags) && fitsPart(part, card, tags),
        },
      ];
    }),
    ...(theme?.parts ?? []).map(
      (part): BuildGoal => ({
        label: part.name,
        part: true,
        goal: part.goal,
        weight: 1.3,
        fits: part.mainType
          ? (card) =>
              mainType !== undefined &&
              hasType(card, "Creature") &&
              hasCreatureType(card, mainType)
          : part.tags?.includes("typal-creature")
            ? (card, tags) =>
                fitsPart(part, card, tags) && rewardsType(card, mainType)
            : (card, tags) => fitsPart(part, card, tags),
      }),
    ),
    ...roles.map(
      ([role, goal]): BuildGoal => ({
        label: role,
        ...(themeOnly(role) && { themeRole: true }),
        goal,
        weight: 1,
        fits: (_, tags) => rolesOf(tags).some((each) => each === role),
      }),
    ),
    {
      label: "threat",
      goal: PACES[bracket ?? 0] ? FAST_THREATS : THREATS,
      weight: 0.8,
      fits: isThreat,
    },
  ];
}

/** Avenger of Zendikar brings its own Plants. */
const makesType = (card: RulesCard, type: string) =>
  new RegExp(`\\bcreates?\\b[^.]*\\b${type}\\b[^.]*\\btokens?\\b`, "i").test(
    text(card),
  );

/** A card that rewards Elves is no payoff for Goblins. */
const rewardsType = (card: RulesCard, type: string | undefined) =>
  type !== undefined &&
  (new RegExp(`\\b${type}s?\\b`, "i").test(
    text(card).replaceAll(card.name, ""),
  ) ||
    /creature type|chosen type/i.test(text(card)));

/**
 * The strongest need counts fully, and others far less, so a card doing many things does not win by
 * count alone. Fitting the theme as well counts more: an Elf that makes mana beats a rock in an Elf deck.
 */
const roleValue = (
  fits: readonly number[],
  needs: readonly number[],
  goals: readonly BuildGoal[],
) =>
  fits
    .map((index) => ({
      need: needs[index] ?? 0,
      part: goals[index]?.part ?? false,
    }))
    .sort((a, b) => b.need - a.need)
    .reduce(
      (total, { need, part }, rank) =>
        total + need * (part && rank > 0 ? PART_AS_WELL : 1 / 4 ** rank),
      0,
    );

/** The creature type a typal deck should follow: one the commander rewards, or else has. */
function chooseType(
  commanders: readonly RulesCard[],
  start: readonly { card: RulesCard; quantity: number }[],
  allowed: readonly Candidate[],
  leaderTags: ReadonlySet<string>,
): string | undefined {
  const creatures = allowed.filter(({ card }) => hasType(card, "Creature"));
  const available = new Map<string, number>();
  for (const { card } of creatures)
    for (const type of subtypes(card))
      available.set(type, (available.get(type) ?? 0) + 1);
  const wanted = new Map<string, number>();
  const want = (type: string, points: number) =>
    wanted.set(type, (wanted.get(type) ?? 0) + points);
  for (const type of available.keys())
    if (leaderTags.has(`typal-${type.toLowerCase()}`)) want(type, 100);
  for (const card of commanders)
    for (const type of subtypes(card)) if (available.has(type)) want(type, 10);
  for (const { card, quantity } of start)
    if (hasType(card, "Creature"))
      for (const type of subtypes(card)) want(type, quantity);
  return [...wanted].sort(
    ([a, m], [b, n]) =>
      n - m ||
      (available.get(b) ?? 0) - (available.get(a) ?? 0) ||
      a.localeCompare(b),
  )[0]?.[0];
}
