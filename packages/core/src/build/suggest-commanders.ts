import { isTypePlan, plansOf, type Side, themeFit } from "../analysis/plans.ts";
import type { ThemeId } from "../analysis/themes.ts";
import { canBeCommander, findPairs } from "../commander/commanders.ts";
import type { Color } from "../commander/types.ts";
import { type Candidate, isLand, MEANINGFUL } from "./workbench.ts";

export interface CommanderRequest {
  /** Cards the deck should have, by Oracle ID. */
  favorites: readonly string[];
  theme?: ThemeId | undefined;
  /** The commander may use only these colors. */
  colors?: readonly Color[] | undefined;
  /** Oracle IDs of the player's cards, to find commanders that many of them fit. */
  collection?: ReadonlySet<string> | undefined;
  /** Suggest only these commanders. */
  only?: ReadonlySet<string> | undefined;
}

/** How a card and a commander fit together in one plan. */
export interface PlanLink {
  plan: string;
  /** What the commander does for the plan. If both do the same, neither needs the other. */
  commander: "rewards" | "supplies";
  card: "rewards" | "supplies";
}

export type CommanderReason =
  /** The player asked for this card, and it can be the commander. */
  | { kind: "favorite" }
  | { kind: "card"; oracleId: string; links: PlanLink[]; tags: string[] }
  | { kind: "theme"; theme: ThemeId }
  /** Colors that the cards the player asked for need, and the other commander does not have. */
  | { kind: "colors"; colors: Color[] }
  /** Cards the player owns that fit, and what most of them have to do with it. */
  | { kind: "collection"; count: number; plans: string[] };

export interface SuggestedCommander {
  oracleId: string;
  reasons: CommanderReason[];
}
export interface CommanderSuggestion extends SuggestedCommander {
  /** Leads the deck together with the first one, and has reasons of its own. */
  partner?: SuggestedCommander;
}

/** Tuned on official decks, by how high their own commander comes when given some of their cards. */
const LINKS: { commander: keyof Side; card: keyof Side; weight: number }[] = [
  { commander: "rewards", card: "supplies", weight: 1 },
  { commander: "rewards", card: "rewards", weight: 0.8 },
  { commander: "supplies", card: "rewards", weight: 0.7 },
  { commander: "supplies", card: "supplies", weight: 0.15 },
];
const SHARED_TAG = 0.4;
/** Below this, a card and a commander have too little in common to mention. */
const WORTH_NAMING = 1.5;
/** About as many nonland cards as a deck has room for. */
const DECK_SPELLS = 62;
const WEIGHTS = { theme: 5, collection: 12, quality: 1 };
/** Two commanders that fit the same thing help a little more than one. */
const SECOND = 0.2;
/** Two commanders are more to think about, so they must be better than one. */
const PAIR_COST = 1;
/** One card could otherwise fill the list, each time with another partner. */
const PAIRS_EACH = 2;

const pairsKnown = new WeakMap<
  readonly Candidate[],
  [Candidate, Candidate][]
>();
/** Remembers the pairs, as many players share the same list of cards. */
function pairsOf(cards: readonly Candidate[]) {
  const known = pairsKnown.get(cards) ?? findPairs(cards);
  pairsKnown.set(cards, known);
  return known;
}

const isWeak = ({ commander, card }: PlanLink) =>
  commander === "supplies" && card === "supplies";
/** The best two. That both supply a plan is only worth saying if there is nothing else. */
function worthNaming(links: { link: PlanLink }[]): PlanLink[] {
  const all = links.map(({ link }) => link);
  const strong = all.filter((link) => !isWeak(link));
  return (strong.length > 0 ? strong : all).slice(0, 2);
}

/** Cards every turn, a low cost and reprints make a commander easier to build with. From 0 to about 1. */
const qualityOf = ({ card, tags, sets }: Candidate) =>
  (tags.includes("repeatable-card-advantage") ? 0.4 : 0) +
  0.1 * Math.max(0, Math.min(3, 6 - card.manaValue)) +
  0.1 * Math.min(3, Math.log(1 + sets));

/**
 * Finds commanders for the cards, theme and colors a player wants, best first. It compares what cards do,
 * not how many people play them. `cards` are all legal cards.
 */
export function suggestCommanders(
  cards: readonly Candidate[],
  request: CommanderRequest,
  limit: number,
): CommanderSuggestion[] {
  const { theme, colors, collection, only } = request;
  const wanted = new Set(request.favorites);
  const favorites = cards.filter(({ card }) => wanted.has(card.oracleId));
  // An unknown or banned card would otherwise be dropped without a word.
  if (favorites.length < wanted.size)
    throw new RangeError("A card is not legal in Commander");

  const plans = new Map(
    cards.map(({ card, tags }) => [card.oracleId, plansOf(card, tags)]),
  );
  const uses = new Map<string, number>();
  const use = (key: string) => uses.set(key, (uses.get(key) ?? 0) + 1);
  for (const { card, tags } of cards) {
    for (const tag of tags) use(tag);
    for (const [plan, side] of plans.get(card.oracleId) ?? []) {
      if (side.rewards) use(`rewards ${plan}`);
      if (side.supplies) use(`supplies ${plan}`);
    }
  }
  /** What few cards do says more than what many do. */
  const rarity = (key: string) => Math.log(cards.length / (uses.get(key) ?? 1));

  const bestLink = (plan: string, leader: Side, other: Side) => {
    let best: { link: PlanLink; score: number } | undefined;
    for (const { commander, card, weight } of LINKS) {
      if (!leader[commander] || !other[card]) continue;
      // Two Goblins do nothing for each other unless one of them says so.
      if (commander === "supplies" && card === "supplies" && isTypePlan(plan))
        continue;
      const score = weight * rarity(`${card} ${plan}`);
      if (!best || score > best.score)
        best = { link: { plan, commander, card }, score };
    }
    return best;
  };
  const linksOf = (leader: Candidate, other: Candidate) => {
    const theirs = plans.get(other.card.oracleId);
    const links: { link: PlanLink; score: number }[] = [];
    for (const [plan, side] of plans.get(leader.card.oracleId) ?? []) {
      const match = theirs?.get(plan);
      if (!match) continue;
      const best = bestLink(plan, side, match);
      if (best) links.push(best);
    }
    const tags = leader.tags.filter(
      (tag) => MEANINGFUL.test(tag) && other.tags.includes(tag),
    );
    return {
      links: links.sort((a, b) => b.score - a.score),
      tags,
      score:
        links.reduce((sum, { score }) => sum + score, 0) +
        SHARED_TAG * tags.reduce((sum, tag) => sum + rarity(tag), 0),
    };
  };

  const needed = [
    ...new Set(favorites.flatMap(({ card }) => card.colorIdentity)),
  ] as Color[];
  const isAllowed = (leaders: readonly Candidate[]) => {
    const identity = leaders.flatMap(({ card }) => card.colorIdentity);
    return (
      leaders.every(({ card }) => !only || only.has(card.oracleId)) &&
      needed.every((color) => identity.includes(color)) &&
      (!colors ||
        identity.every((color) => (colors as string[]).includes(color)))
    );
  };
  const teams: Candidate[][] = [
    ...cards.filter(({ card }) => canBeCommander(card)).map((card) => [card]),
    ...pairsOf(cards),
  ].filter(isAllowed);
  const owned = collection
    ? cards.filter(({ card }) => collection.has(card.oracleId) && !isLand(card))
    : [];

  // Collections can have thousands of cards, so this visits only those with a plan or tag in common.
  const ownedByPlan = new Map<string, { index: number; side: Side }[]>();
  const ownedByTag = new Map<string, number[]>();
  const add = <T>(map: Map<string, T[]>, key: string, value: T) => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  owned.forEach(({ card, tags }, index) => {
    for (const [plan, side] of plans.get(card.oracleId) ?? [])
      add(ownedByPlan, plan, { index, side });
    for (const tag of new Set(tags))
      if (MEANINGFUL.test(tag)) add(ownedByTag, tag, index);
  });
  /** How well each of the player's cards fits a commander, by its place in `owned`. */
  const ownedFit = remember((leader: Candidate) => {
    const scores = new Map<number, number>();
    const raise = (index: number, by: number) =>
      scores.set(index, (scores.get(index) ?? 0) + by);
    const planCards = new Map<string, number[]>();
    for (const [plan, side] of plans.get(leader.card.oracleId) ?? [])
      for (const { index, side: theirs } of ownedByPlan.get(plan) ?? []) {
        const found = bestLink(plan, side, theirs);
        if (!found) continue;
        raise(index, found.score);
        if (!isWeak(found.link)) add(planCards, plan, index);
      }
    for (const tag of new Set(leader.tags))
      for (const index of ownedByTag.get(tag) ?? [])
        raise(index, SHARED_TAG * rarity(tag));
    return { scores, planCards };
  });
  /** How well the player's cards in the right colors fit. The total is for as many as a deck holds. */
  const collectionFit = (team: readonly Candidate[]) => {
    const identity = team.flatMap(({ card }) => card.colorIdentity);
    const parts = team.map(ownedFit);
    const fits = new Map<number, number>();
    for (const index of new Set(
      parts.flatMap(({ scores }) => [...scores.keys()]),
    )) {
      const card = owned[index]?.card;
      const score = together(parts.map(({ scores }) => scores.get(index) ?? 0));
      if (
        card &&
        score >= WORTH_NAMING &&
        team.every((leader) => leader.card !== card) &&
        card.colorIdentity.every((color) => identity.includes(color))
      )
        fits.set(index, score);
    }
    const planCards = new Map<string, Set<number>>();
    for (const part of parts)
      for (const [plan, list] of part.planCards) {
        const all = planCards.get(plan) ?? new Set();
        planCards.set(plan, all);
        for (const index of list) if (fits.has(index)) all.add(index);
      }
    return {
      total: [...fits.values()]
        .sort((a, b) => b - a)
        .slice(0, DECK_SPELLS)
        .reduce((sum, score) => sum + score, 0),
      count: fits.size,
      plans: [...planCards]
        .filter(([, all]) => all.size > 0)
        .sort(([a, x], [b, y]) => y.size - x.size || a.localeCompare(b))
        .slice(0, 2)
        .map(([plan]) => plan),
    };
  };
  const collections = new Map(
    owned.length > 0
      ? teams.map((team) => [team, collectionFit(team)] as const)
      : [],
  );
  const mostOwned = [...collections.values()].reduce(
    (most, { total }) => Math.max(most, total),
    1,
  );

  /** What one commander does for the player's wishes. */
  const wishesOf = remember((leader: Candidate) => {
    const reasons: CommanderReason[] = [];
    const scores = favorites.map((favorite) => {
      if (favorite === leader) {
        reasons.push({ kind: "favorite" });
        return 100;
      }
      const fit = linksOf(leader, favorite);
      if (fit.score >= WORTH_NAMING)
        reasons.push({
          kind: "card",
          oracleId: favorite.card.oracleId,
          links: worthNaming(fit.links),
          tags: fit.links.length > 0 ? [] : fit.tags,
        });
      return fit.score;
    });
    const fit = theme ? themeFit(theme, new Set(leader.tags)) : 0;
    if (theme && fit >= 0.4) reasons.push({ kind: "theme", theme });
    return { reasons, scores: [...scores, WEIGHTS.theme * fit] };
  });

  const scored = teams.flatMap((team) => {
    const parts = team.map(wishesOf);
    const members = team.map((leader, index): SuggestedCommander => {
      const others = new Set<string>(
        team.flatMap((other) =>
          other === leader ? [] : other.card.colorIdentity,
        ),
      );
      const adds = needed.filter(
        (color) =>
          leader.card.colorIdentity.includes(color) && !others.has(color),
      );
      return {
        oracleId: leader.card.oracleId,
        reasons: [
          ...(parts[index]?.reasons ?? []),
          ...(team.length > 1 && adds.length > 0
            ? [{ kind: "colors" as const, colors: adds }]
            : []),
        ],
      };
    });
    const mine = collections.get(team);
    // Both must do something. Otherwise one is only along for the ride.
    if (
      team.length > 1 &&
      !members.every(({ reasons }) => reasons.length > 0) &&
      !(mine && team.every((leader) => ownedFit(leader).planCards.size > 0))
    )
      return [];
    const score =
      favorites.reduce(
        (sum, _, index) =>
          sum + together(parts.map(({ scores }) => scores[index] ?? 0)),
        0,
      ) +
      together(parts.map(({ scores }) => scores[favorites.length] ?? 0)) +
      (WEIGHTS.quality * team.reduce((sum, each) => sum + qualityOf(each), 0)) /
        team.length +
      (mine ? (WEIGHTS.collection * mine.total) / mostOwned : 0) -
      (team.length > 1 ? PAIR_COST : 0);
    const [first, partner] = members;
    if (!first) return [];
    if (mine && mine.count > 0)
      first.reasons.push({
        kind: "collection",
        count: mine.count,
        plans: mine.plans,
      });
    return [{ ...first, ...(partner && { partner }), score }];
  });

  const inPairs = new Map<string, number>();
  const found: CommanderSuggestion[] = [];
  for (const { score: _, ...suggestion } of scored.sort(
    (a, b) =>
      b.score - a.score ||
      (a.oracleId < b.oracleId ? -1 : a.oracleId > b.oracleId ? 1 : 0),
  )) {
    if (found.length >= limit) break;
    if (suggestion.partner) {
      const pair = [suggestion.oracleId, suggestion.partner.oracleId];
      if (pair.some((id) => (inPairs.get(id) ?? 0) >= PAIRS_EACH)) continue;
      for (const id of pair) inPairs.set(id, (inPairs.get(id) ?? 0) + 1);
    }
    found.push(suggestion);
  }
  return found;
}

/** How well a team does something: mostly as well as its best member. */
const together = (scores: readonly number[]) => {
  const best = Math.max(0, ...scores);
  return best + SECOND * (scores.reduce((sum, each) => sum + each, 0) - best);
};

function remember<Key extends object, Value>(work: (key: Key) => Value) {
  const known = new Map<Key, Value>();
  return (key: Key): Value => {
    const value = known.get(key) ?? work(key);
    known.set(key, value);
    return value;
  };
}
