import { isTypePlan, plansOf, type Side, themeFit } from "../analysis/plans.ts";
import type { ThemeId } from "../analysis/themes.ts";
import { canBeCommander } from "../commander/commanders.ts";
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
  /** Cards the player owns that fit, and what most of them have to do with it. */
  | { kind: "collection"; count: number; plans: string[] };

export interface CommanderSuggestion {
  oracleId: string;
  reasons: CommanderReason[];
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

  const needed = new Set(favorites.flatMap(({ card }) => card.colorIdentity));
  const leaders = cards.filter(
    ({ card }) =>
      canBeCommander(card) &&
      (!only || only.has(card.oracleId)) &&
      [...needed].every((color) => card.colorIdentity.includes(color)) &&
      (!colors ||
        card.colorIdentity.every((color) =>
          (colors as string[]).includes(color),
        )),
  );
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
  /** How well the player's cards in the commander's colors fit it. The total is for as many as a deck holds. */
  const collectionFit = (leader: Candidate) => {
    const identity = leader.card.colorIdentity;
    const scores = new Float64Array(owned.length);
    const planCards = new Map<string, number[]>();
    for (const [plan, side] of plans.get(leader.card.oracleId) ?? [])
      for (const { index, side: theirs } of ownedByPlan.get(plan) ?? []) {
        const found = bestLink(plan, side, theirs);
        if (!found) continue;
        scores[index] = (scores[index] ?? 0) + found.score;
        if (!isWeak(found.link)) add(planCards, plan, index);
      }
    for (const tag of new Set(leader.tags))
      for (const index of ownedByTag.get(tag) ?? [])
        scores[index] = (scores[index] ?? 0) + SHARED_TAG * rarity(tag);
    const fits = new Set<number>();
    scores.forEach((score, index) => {
      const card = owned[index]?.card;
      if (
        card &&
        score >= WORTH_NAMING &&
        card !== leader.card &&
        card.colorIdentity.every((color) => identity.includes(color))
      )
        fits.add(index);
    });
    return {
      total: [...fits]
        .map((index) => scores[index] ?? 0)
        .sort((a, b) => b - a)
        .slice(0, DECK_SPELLS)
        .reduce((sum, score) => sum + score, 0),
      count: fits.size,
      plans: [...planCards]
        .map(([plan, list]) => ({
          plan,
          count: list.filter((index) => fits.has(index)).length,
        }))
        .filter(({ count }) => count > 0)
        .sort((a, b) => b.count - a.count || a.plan.localeCompare(b.plan))
        .slice(0, 2)
        .map(({ plan }) => plan),
    };
  };
  const collections = new Map(
    owned.length > 0
      ? leaders.map((leader) => [leader, collectionFit(leader)] as const)
      : [],
  );
  const mostOwned = Math.max(
    1,
    ...[...collections.values()].map(({ total }) => total),
  );

  return leaders
    .map((leader) => {
      const { oracleId } = leader.card;
      const reasons: CommanderReason[] = [];
      let score = WEIGHTS.quality * qualityOf(leader);
      for (const favorite of favorites) {
        if (favorite === leader) {
          reasons.push({ kind: "favorite" });
          score += 100;
          continue;
        }
        const fit = linksOf(leader, favorite);
        score += fit.score;
        if (fit.score >= WORTH_NAMING)
          reasons.push({
            kind: "card",
            oracleId: favorite.card.oracleId,
            links: worthNaming(fit.links),
            tags: fit.links.length > 0 ? [] : fit.tags,
          });
      }
      if (theme) {
        const fit = themeFit(theme, new Set(leader.tags));
        score += WEIGHTS.theme * fit;
        if (fit >= 0.4) reasons.push({ kind: "theme", theme });
      }
      const mine = collections.get(leader);
      if (mine) {
        score += (WEIGHTS.collection * mine.total) / mostOwned;
        if (mine.count > 0)
          reasons.push({
            kind: "collection",
            count: mine.count,
            plans: mine.plans,
          });
      }
      return { oracleId, reasons, score };
    })
    .sort((a, b) => b.score - a.score || (a.oracleId < b.oracleId ? -1 : 1))
    .slice(0, limit)
    .map(({ oracleId, reasons }) => ({ oracleId, reasons }));
}
