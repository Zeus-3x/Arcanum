import {
  cheapHelp,
  type Goal,
  mostLands,
  ROLE_GOALS,
  rolesOf,
} from "../analysis/card-roles.ts";
import {
  isStrayPayoff,
  isThreat,
  stopsAllGraveyards,
} from "../analysis/problems.ts";
import { fitsPart, THEMES, type Theme } from "../analysis/themes.ts";
import {
  type BuildLimits,
  type CardSupply,
  checkBuildRequest,
} from "../build-request.ts";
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
import type { CardConstraint, Conflict } from "../constraints.ts";
import {
  basicsFor,
  colorShares,
  colorsGiven,
  dualValue,
  mostDuals,
  splitBasics,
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
}

/** Why the builder added a card, as facts from the moment it was chosen. */
export type BuildReason =
  /** Something the deck was short of. `goal` is a role, "threat", or the name of a part of the theme. */
  | { kind: "need"; goal: string; had: number; aim: number }
  /** Scryfall tags the card shares with a commander. */
  | { kind: "commander"; tags: string[] }
  | { kind: "printed"; sets: number }
  | { kind: "locked" | "preferred" | "owned" }
  | { kind: "land"; colors: Color[] }
  | { kind: "basic_land" }
  /** Nothing in particular was missing. It scored best of what was left. */
  | { kind: "best_left" };

export type BuildResult =
  | {
      ok: true;
      deck: CommanderDeck;
      /** Copies added. */
      added: number;
      /** For each card that was not in the deck before, most important first. */
      reasons: Map<string, BuildReason[]>;
      /** Things the player should know, such as too few owned cards. */
      notes: string[];
    }
  | { ok: false; conflicts: Conflict[] };

/** Weights are starting values, tuned by reading decks built for the test requests. */
const WEIGHTS = {
  quality: 3,
  synergy: 1.2,
  preferred: 5,
  owned: 0.3,
  /** Per mana over 2. */
  cost: 0.12,
  /** Extra per mana over 3 while the deck is already expensive. */
  costWhenHigh: 0.25,
  /** Per extra symbol of one color, per extra color in the deck. */
  strictColors: 0.15,
  price: 0.25,
  drawback: 0.35,
  wrongSupport: 2.5,
  /** A payoff for a plan this deck does not have. */
  strayPayoff: 1.5,
};
const HIGH_AVERAGE = 3.3;
/** Without a chosen bracket, picks stay within this one's guidelines. */
const DEFAULT_BRACKET = 3;
const THREATS: Goal = { min: 16, aim: 24, max: 40 };
const COUNTERSPELLS: Goal = { min: 5, aim: 8, max: 12 };
const PROTECTION: Goal = { min: 3, aim: 5, max: 9 };
/** A single card may use this many times an even share of the money left. */
const PRICE_SHARE = 4;
const LAND_BUDGET = 0.12;
/** From this many sets on, reprints are worth giving as a reason. */
const OFTEN_PRINTED = 10;
/** Lands above the usual number before we say so. */
const EXTRA_LANDS = 3;

/** Tags that say what a commander cares about. The rest describe names, cycles or card styles. */
const MEANINGFUL =
  /-matters$|^synergy-|^typal-(?!creature$)|landfall|^reanimate|^sacrifice-outlet|repeatable-creature-tokens|cast-trigger-you|blood-artist|lifegain|mill|flicker/;
/** Cards that do little unless the rest of the deck plays along. */
const NEEDS_SUPPORT =
  /^synergy-(?!instant$|sorcery$|token|creature$)|^typal-(?!creature$)/;
const DRAWBACKS = ["drawback", "group-hug", "symmetrical"];

const isLand = (card: RulesCard) => hasType(card, "Land");
const text = (card: RulesCard) =>
  card.faces.map((face) => face.oracleText).join("\n");

/** Newer cards have had little time to be reprinted, so they start higher. */
const NEW_YEARS = 3;
const NEW_QUALITY = 0.35;
/** From 0 to about 1. Only a hint, since a card printed once may be just as good. */
const qualityOf = (
  { card, sets, commanderSets }: Candidate,
  newSince: string,
) =>
  Math.max(
    (Math.log(1 + sets) + Math.log(1 + commanderSets)) / Math.log(41 * 21),
    (card.releasedAt ?? "") >= newSince ? NEW_QUALITY : 0,
  );
/** Counted from the newest card, not from today, so the same card data gives the same deck. */
function newCardsSince(candidates: readonly Candidate[]): string {
  const newest = candidates.reduce(
    (latest, { card }) =>
      card.releasedAt && card.releasedAt > latest ? card.releasedAt : latest,
    "",
  );
  return `${Number(newest.slice(0, 4)) - NEW_YEARS}${newest.slice(4)}`;
}

const needFor = ({ min, aim, max }: Goal, count: number) =>
  count < min
    ? 1.5
    : count < aim
      ? 1.5 - (0.9 * (count - min + 1)) / (aim - min + 1)
      : count < max
        ? -0.25
        : -0.8;

/**
 * Fills a deck to its full size. It adds one card at a time, choosing what the deck needs most, then
 * lands to match. The same input always gives the same deck. Every lock, exclusion and limit holds, or
 * it returns the conflicts instead.
 */
export function buildDeck(input: BuildInput): BuildResult {
  const { deck, constraints, limits, supply } = input;
  const cards = new Map(input.cards);
  const tagsOf = new Map(input.tagsOf);
  for (const { card, tags } of input.candidates) {
    cards.set(card.oracleId, card);
    tagsOf.set(card.oracleId, tags);
  }

  const check = checkBuildRequest(deck, constraints, limits, cards, supply);
  if (check.status === "needs_commander")
    return refuse("needs_commander", "Choose a commander before building", [
      "change_commander",
    ]);
  if (check.status === "impossible")
    return { ok: false, conflicts: check.conflicts };

  const start = new Map(
    deck.cards.map(({ oracleId, quantity }) => [oracleId, quantity]),
  );
  for (const { oracleId, kind, quantity } of constraints)
    if (kind === "require" && !deck.commanders.includes(oracleId))
      start.set(oracleId, Math.max(quantity, start.get(oracleId) ?? 0));

  const companion = deck.companion ? cards.get(deck.companion) : undefined;
  const bigger =
    COMPANIONS.get(deck.companion ?? "")?.rule === "twenty_extra_cards";
  const room =
    DECK_SIZE +
    (bigger ? 20 : 0) -
    deck.commanders.length -
    sum(start.values());
  if (room <= 0)
    return refuse(
      "deck_full",
      room === 0
        ? "The deck is already full"
        : "The deck and locked cards take more slots than a deck has",
      ["remove_from_deck"],
    );
  const kept = checkKept(input, start, cards);
  if (kept) return kept;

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
  let money =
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
  const landMoney = identity.length > 1 ? money * LAND_BUDGET : 0;

  const theme: Theme | undefined = deck.theme && THEMES[deck.theme];
  const leaderTags = new Set(
    deck.commanders.flatMap((id) => tagsOf.get(id) ?? []),
  );
  const lockedTags = [...start.keys()].flatMap((id) => tagsOf.get(id) ?? []);
  const supported = new Set([...leaderTags, ...lockedTags]);
  const mainType = theme?.parts.some((part) => part.mainType)
    ? chooseType(commanders, known(start, cards), allowed, leaderTags)
    : undefined;
  if (mainType) supported.add(`typal-${mainType.toLowerCase()}`);

  const goals = buildGoals(theme, mainType, identity);
  const newSince = newCardsSince(input.candidates);
  const useBracket = BRACKETS.find(
    ({ number }) => number === (limits.bracket ?? DEFAULT_BRACKET),
  );
  const changers = { all: 0, fastMana: 0 };
  const countChanger = (id: string) => {
    if (!GAME_CHANGERS.has(id)) return;
    changers.all++;
    if (GAME_CHANGERS.get(id) === "permanent_fast_mana") changers.fastMana++;
  };
  for (const id of [
    ...deck.commanders,
    ...(deck.companion ? [deck.companion] : []),
    ...start.keys(),
  ])
    countChanger(id);
  const fitsBracket = (id: string) => {
    const kind = GAME_CHANGERS.get(id);
    if (!kind || !useBracket) return true;
    const { max_game_changers: most, max_permanent_fast_mana_game_changers } =
      useBracket;
    return (
      (most === null || changers.all < most) &&
      (kind !== "permanent_fast_mana" ||
        max_permanent_fast_mana_game_changers === null ||
        changers.fastMana < max_permanent_fast_mana_game_changers)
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
    .map((candidate) => {
      const { card, tags } = candidate;
      const id = card.oracleId;
      const shared = linked.filter((tag) => tags.includes(tag));
      const synergy = Math.min(
        1.5,
        shared.reduce((total, tag) => total + rarity(tag), 0) / 5,
      );
      const needs = tags.filter((tag) => NEEDS_SUPPORT.test(tag));
      const strict = deckFaces(card).reduce((most, { manaCost }) => {
        const counts = [..."WUBRG"].map(
          (color) => manaCost.split(`{${color}}`).length - 1,
        );
        return Math.max(most, ...counts);
      }, 0);
      const score =
        WEIGHTS.quality * qualityOf(candidate, newSince) +
        WEIGHTS.synergy * synergy +
        (preferred.has(id) ? WEIGHTS.preferred : 0) +
        (owned && own(id) ? WEIGHTS.owned : 0) -
        WEIGHTS.cost * Math.max(0, card.manaValue - 2) -
        WEIGHTS.strictColors * Math.max(0, strict - 1) * (identity.length - 1) -
        WEIGHTS.price * Math.log(1 + cents(id) / 500) -
        (DRAWBACKS.some((tag) => tags.includes(tag)) ? WEIGHTS.drawback : 0) -
        (needs.length > 0 && !needs.some((tag) => supported.has(tag))
          ? WEIGHTS.wrongSupport
          : 0) -
        (isStrayPayoff(card, tags, deck.theme) ? WEIGHTS.strayPayoff : 0);
      return {
        card,
        id,
        score,
        shared,
        sets: candidate.sets,
        fits: goals.flatMap((goal, index) =>
          goal.fits(card, tags) ? [index] : [],
        ),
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

  const startLands = known(start, cards).filter(({ card }) => isLand(card));
  const landsNow = startLands.reduce((n, { quantity }) => n + quantity, 0);
  let spellCount = startSpells.reduce((n, { quantity }) => n + quantity, 0);
  let manaValue = startSpells.reduce(
    (n, { card, quantity }) => n + card.manaValue * quantity,
    0,
  );
  let cheap = startSpells.reduce(
    (n, { card, quantity }) =>
      n + (cheapHelp(card, tagsOf.get(card.oracleId) ?? []) ? quantity : 0),
    0,
  );
  const landsWanted = () =>
    Math.round(
      ((theme?.lands?.aim ??
        mostLands(spellCount ? manaValue / spellCount : 3, cheap) - 1) *
        (room + sum(start.values()))) /
        99,
    );

  const picked: (typeof spells)[number][] = [];
  const inDeck = new Set(deck.cards.map(({ oracleId }) => oracleId));
  const reasons = new Map<string, BuildReason[]>(
    [...start.keys()]
      .filter((id) => !inDeck.has(id))
      .map((id) => [id, [{ kind: "locked" }]]),
  );
  /** Reasons that hold for spells and lands alike. */
  const general = (id: string, sets: number): BuildReason[] => [
    ...(preferred.has(id) ? [{ kind: "preferred" as const }] : []),
    ...(owned && own(id) ? [{ kind: "owned" as const }] : []),
    ...(sets >= OFTEN_PRINTED ? [{ kind: "printed" as const, sets }] : []),
  ];
  while (picked.length + Math.max(0, landsWanted() - landsNow) < room) {
    const left = room - picked.length - Math.max(0, landsWanted() - landsNow);
    const most = Math.max(0, money - landMoney);
    const share = (most / left) * PRICE_SHARE;
    const high = spellCount > 0 && manaValue / spellCount > HIGH_AVERAGE;
    const needs = goals.map(
      ({ goal, weight }, index) => weight * needFor(goal, counts[index] ?? 0),
    );
    let best: (typeof spells)[number] | undefined;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const spell of spells) {
      if (spell.used) continue;
      const price = cents(spell.id);
      if (price > most || price > share || !fitsBracket(spell.id)) continue;
      const score =
        spell.score +
        roleValue(spell.fits, needs) -
        (high
          ? WEIGHTS.costWhenHigh * Math.max(0, spell.card.manaValue - 3)
          : 0);
      if (score > bestScore) {
        best = spell;
        bestScore = score;
      }
    }
    if (!best) break;
    best.used = true;
    picked.push(best);
    money -= cents(best.id);
    countChanger(best.id);
    spellCount++;
    manaValue += best.card.manaValue;
    if (cheapHelp(best.card, tagsOf.get(best.id) ?? [])) cheap++;
    const why: BuildReason[] = [
      ...[...best.fits]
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
      ...(best.shared.length > 0
        ? [{ kind: "commander" as const, tags: best.shared }]
        : []),
    ];
    reasons.set(best.id, [
      ...(why.length > 0 ? why : [{ kind: "best_left" as const }]),
      ...general(best.id, best.sets),
    ]);
    for (const index of best.fits) counts[index] = (counts[index] ?? 0) + 1;
  }

  const finalCards = new Map(start);
  for (const { id } of picked) finalCards.set(id, 1);
  const landRoom = room - picked.length;
  addLands(landRoom);

  const result: CommanderDeck = {
    ...deck,
    cards: [...finalCards].map(([oracleId, quantity]) => ({
      oracleId,
      quantity,
    })),
  };
  const { status, issues } = validateCommanderDeck(result, cards);
  const broken = checkKept(input, finalCards, cards);
  if (status === "illegal" || broken)
    throw new Error(
      `The builder made a deck that breaks a rule: ${[
        ...issues.filter(({ severity }) => severity === "error"),
        ...(broken?.conflicts ?? []),
      ]
        .map(({ message }) => message)
        .join("; ")}`,
    );
  const extra = landsNow + landRoom - landsWanted();
  return {
    ok: true,
    deck: result,
    added: room,
    reasons,
    notes:
      extra >= EXTRA_LANDS
        ? [
            `Only ${picked.length} fitting cards were available, so about ${extra} basic lands fill the remaining slots.`,
          ]
        : [],
  };

  function addLands(count: number) {
    const landCards = allowed.filter(({ card }) => isLand(card));
    const basics = basicsFor(
      landCards.map(({ card }) => card),
      identity,
    );
    if (basics.length === 0)
      throw new Error("The card catalog has no basic lands for these colors");
    const spellList = [
      ...startSpells,
      ...picked.map(({ card }) => ({ card, quantity: 1 })),
    ];
    const shares = colorShares(spellList, commanders, identity);
    const sources = new Map<Color, number>();
    const addSource = (colors: readonly Color[], copies: number) => {
      for (const color of colors)
        sources.set(color, (sources.get(color) ?? 0) + copies);
    };
    let duals = 0;
    for (const { card, quantity } of startLands) {
      const colors = colorsGiven(card, identity, basics);
      addSource(colors, quantity);
      if (colors.length > 1) duals += quantity;
    }
    const ranked = landCards
      .filter(
        ({ card, tags }) =>
          !isBasicLand(card) && !tags.includes("mass-land-denial"),
      )
      .flatMap((candidate) => {
        const colors = colorsGiven(candidate.card, identity, basics);
        const value = dualValue(candidate.card, colors, shares);
        const id = candidate.card.oracleId;
        return value === undefined
          ? []
          : [
              {
                id,
                colors,
                sets: candidate.sets,
                score:
                  value +
                  qualityOf(candidate, newSince) +
                  (preferred.has(id) ? WEIGHTS.preferred : 0) +
                  (owned && own(id) ? WEIGHTS.owned : 0) -
                  WEIGHTS.price * Math.log(1 + cents(id) / 500),
              },
            ];
      })
      .sort((a, b) => b.score - a.score);
    let left = count;
    // Some basics always stay, for cards that search for them and against cards that punish the rest.
    const mostNow = Math.min(
      mostDuals(identity) - duals,
      count - identity.length,
    );
    let added = 0;
    for (const { id, colors, sets } of ranked) {
      if (added >= mostNow) break;
      const share = (money / (mostNow - added)) * PRICE_SHARE;
      if (cents(id) > money || cents(id) > share || !fitsBracket(id)) continue;
      finalCards.set(id, 1);
      countChanger(id);
      money -= cents(id);
      addSource(colors, 1);
      reasons.set(id, [{ kind: "land", colors }, ...general(id, sets)]);
      added++;
      left--;
    }
    for (const { oracleId, quantity } of splitBasics(
      left,
      basics,
      shares,
      sources,
    )) {
      if (!start.has(oracleId)) reasons.set(oracleId, [{ kind: "basic_land" }]);
      finalCards.set(oracleId, (finalCards.get(oracleId) ?? 0) + quantity);
    }
  }
}

const refuse = (
  code: string,
  message: string,
  resolutions: Conflict["resolutions"],
): BuildResult => ({
  ok: false,
  conflicts: [{ code, message, cards: [], resolutions }],
});

const sum = (numbers: Iterable<number>) => {
  let total = 0;
  for (const n of numbers) total += n;
  return total;
};

const known = (
  copies: ReadonlyMap<string, number>,
  cards: ReadonlyMap<string, RulesCard>,
) =>
  [...copies].flatMap(([id, quantity]) => {
    const card = cards.get(id);
    return card ? [{ card, quantity }] : [];
  });

/** Checks every card as if it were locked. Cards that are not can simply be removed. */
function checkKept(
  { deck, constraints, limits, supply }: BuildInput,
  copies: ReadonlyMap<string, number>,
  cards: ReadonlyMap<string, RulesCard>,
): { ok: false; conflicts: Conflict[] } | undefined {
  const { conflicts } = checkBuildRequest(
    deck,
    [
      ...constraints.filter(({ kind }) => kind === "exclude"),
      ...[...copies].map(([oracleId, quantity]) => ({
        oracleId,
        kind: "require" as const,
        quantity,
      })),
    ],
    limits,
    cards,
    supply,
  );
  if (conflicts.length === 0) return undefined;
  const locked = new Set(
    constraints.filter(({ kind }) => kind === "require").map((c) => c.oracleId),
  );
  return {
    ok: false,
    conflicts: conflicts.map((conflict) => ({
      ...conflict,
      resolutions: conflict.resolutions.map((way) =>
        way === "remove_constraint" &&
        conflict.cards.some((id) => copies.has(id) && !locked.has(id))
          ? "remove_from_deck"
          : way,
      ),
    })),
  };
}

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
  goal: Goal;
  weight: number;
  fits: (card: RulesCard, tags: readonly string[]) => boolean;
}

/** What the theme wants, beside enough ways to win and, if it leans on the commander, protection. */
function buildGoals(
  theme: Theme | undefined,
  mainType: string | undefined,
  identity: readonly Color[],
): BuildGoal[] {
  const roles = Object.entries({
    ...(theme?.needsCommander && { protection: PROTECTION }),
    // Only blue has enough counterspells, so the theme itself cannot ask for them.
    ...(theme === THEMES.control &&
      identity.includes("U") && { stack_interaction: COUNTERSPELLS }),
    ...(theme?.goals ?? ROLE_GOALS),
  });
  return [
    ...(theme?.parts ?? []).map(
      (part): BuildGoal => ({
        label: part.name,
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
        goal,
        weight: 1,
        fits: (_, tags) => rolesOf(tags).some((each) => each === role),
      }),
    ),
    { label: "threat", goal: THREATS, weight: 0.8, fits: isThreat },
  ];
}

/** A card that rewards Elves is no payoff for Goblins. */
const rewardsType = (card: RulesCard, type: string | undefined) =>
  type !== undefined &&
  (new RegExp(`\\b${type}s?\\b`, "i").test(
    text(card).replaceAll(card.name, ""),
  ) ||
    /creature type|chosen type/i.test(text(card)));

/** The strongest need counts fully, and others less, so a card doing many things does not win by count alone. */
const roleValue = (fits: readonly number[], needs: readonly number[]) =>
  fits
    .map((index) => needs[index] ?? 0)
    .sort((a, b) => b - a)
    .reduce((total, need, rank) => total + need / 4 ** rank, 0);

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
