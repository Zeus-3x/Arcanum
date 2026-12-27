import type { Goal } from "../analysis/card-roles.ts";
import type { ManaColor } from "../analysis/land-colors.ts";
import { isBasicLand } from "../commander/card-facts.ts";
import { DECK_SIZE, GAME_CHANGERS } from "../commander/config.ts";
import type { Color, CommanderDeck, RulesCard } from "../commander/types.ts";
import { withCopies } from "../edit-deck.ts";
import { mostToSpend } from "./build-deck.ts";
import { colorShares, colorsGiven, splitBasics } from "./build-lands.ts";
import { compareProblems, judgeDeck } from "./compare-decks.ts";
import { judgeCards, type WeakReason } from "./judge-cards.ts";
import {
  type BuildInput,
  type BuildReason,
  countErrors,
  indexCards,
  isLand,
  known,
  type Spell,
  sum,
} from "./workbench.ts";

/** What a package is for. `from` and `to` are the numbers before and after it. */
export type PackageAim =
  /** Something the deck has too little of. `goal` is as in `BuildReason`. */
  | { kind: "goal"; goal: string; from: number; to: number; aim: number }
  | { kind: "more_lands" | "fewer_lands"; from: number; to: number }
  /** Cheaper to cast. The numbers are average mana values. */
  | { kind: "curve"; from: number; to: number }
  /** Cheaper to buy, as the deck is over its budget. In US dollars. */
  | { kind: "budget"; from: number; to: number; budget: number };

/** Numbers to compare a deck by. */
export interface DeckNumbers {
  lands: number;
  averageManaValue: number;
  /** Chance of having a land for each of the first four turns. */
  fourLands: number;
  /** Lands that make each color. */
  colors: { color: ManaColor; lands: number }[];
  /** What the cards the player does not own cost together, in US dollars. Unknown prices are left out. */
  toBuy: number;
}

/** Several cuts and additions that only make sense together. The deck keeps its size. */
export interface Package {
  aim: PackageAim;
  /** `reasons` can be empty: the card is fine, but the deck can miss it most easily. */
  cuts: { card: RulesCard; quantity: number; reasons: WeakReason[] }[];
  adds: {
    card: RulesCard;
    quantity: number;
    reasons: BuildReason[];
    owned: boolean;
    /** The cheapest known price in US dollars. Null if unknown. */
    usd: number | null;
  }[];
  before: DeckNumbers;
  after: DeckNumbers;
  /** Every goal whose number changes, the one it is for included. */
  goals: { goal: string; from: number; to: number; aim: Goal["aim"] }[];
  solves: string[];
  causes: string[];
}

const MOST_PACKAGES = 4;
/** More changes at once are hard to judge. After accepting one package, the next can go further. */
const MOST_CHANGES = 5;
/** One change is a swap, and those are suggested card by card. */
const FEWEST_CHANGES = 2;
/** How much better a new card must be than the one it replaces, by the builder's score. */
const LEAST_GAIN = 0.5;
/** Mana values of the cards to leave and to come in when a deck costs too much to cast. */
const HEAVY = 5;
const LIGHT = 3;
/** Official decks average about 3.4. */
const HEAVY_AVERAGE = 3.8;
/** A cheaper card must cost at most this share of the old one's price. */
const MUCH_CHEAPER = 0.25;

/**
 * Finds what a full deck lacks most and plans several changes for each. Every package is planned alone, on
 * the deck as it is now. Locks, exclusions and limits hold, and no other goal drops below what it needs.
 * Empty if the deck is not full or lacks nothing.
 */
export function suggestPackages(input: BuildInput): Package[] {
  const { deck, limits, supply, constraints } = input;
  const { cards } = indexCards(input);
  const size = deck.commanders.length + sum(deck.cards.map((c) => c.quantity));
  if (size < DECK_SIZE) return [];
  const { bench, olds, news, worth, faults } = judgeCards(input);
  const { goals, counts, identity, basics, commanders, startSpells } = bench;
  const start = [...counts];
  const now = judgeDeck(input, deck, identity);
  const compare = compareProblems(input, identity);
  const errors = countErrors(deck, cards);
  const has = (code: string) =>
    now.problems.some((problem) => problem.code === code);

  const plans: { short: number; plan: () => Package | undefined }[] = [];
  const { lands: landRange } = now;
  if (landRange && has("too_few_lands"))
    plans.push({ short: 3, plan: () => moreLands(landRange.min) });
  if (landRange && has("too_many_lands"))
    plans.push({ short: 2, plan: () => fewerLands(landRange.max) });
  if (bench.money < 0) plans.push({ short: 4, plan: cheaperToBuy });
  if (now.mana.averageManaValue > HEAVY_AVERAGE)
    plans.push({ short: 0.5, plan: cheaperToCast });
  goals.forEach(({ goal, weight }, index) => {
    const count = counts[index] ?? 0;
    if (count < goal.min)
      plans.push({
        short: (weight * (goal.min - count)) / goal.min,
        plan: () => moreOf(index),
      });
  });

  const packages: Package[] = [];
  for (const { plan } of plans.sort((a, b) => b.short - a.short)) {
    if (packages.length === MOST_PACKAGES) break;
    start.forEach((count, index) => {
      counts[index] = count;
    });
    const found = plan();
    if (found && !(found.causes.length > 0 && found.solves.length === 0))
      packages.push(found);
  }
  return packages;

  /** Changes made so far, with the money and Game Changers they take. */
  function draft() {
    const cuts: Package["cuts"] = [];
    const adds: Omit<Package["adds"][number], "owned" | "usd">[] = [];
    const used = new Set<string>();
    let money = bench.money;
    let changers = 0;
    const count = (spell: Spell, by: number) => {
      for (const index of spell.fits) counts[index] = (counts[index] ?? 0) + by;
    };
    return {
      cuts,
      adds,
      money: () => money,
      free: ({ id }: Spell) => !used.has(id),
      affordable: ({ id }: Spell, freed = 0) =>
        bench.cents(id) <= Math.max(0, money) + freed &&
        // The bracket's limit was checked for one more, not for several.
        !(GAME_CHANGERS.has(id) && changers > 0) &&
        !adds.some(({ card }) => bench.isBarredPair(card.oracleId, id)),
      cut: (spell: Spell) => {
        const reasons = faults(spell, bench.needs(spell.fits));
        used.add(spell.id);
        cuts.push({ card: spell.card, quantity: 1, reasons });
        money += bench.cents(spell.id);
        count(spell, -1);
      },
      add: (spell: Spell) => {
        const reasons = bench.reasonsFor(spell, bench.needs());
        used.add(spell.id);
        adds.push({ card: spell.card, quantity: 1, reasons });
        money -= bench.cents(spell.id);
        if (GAME_CHANGERS.has(spell.id)) changers++;
        count(spell, 1);
      },
      spend: (cents: number) => {
        money -= cents;
      },
    };
  }
  type Draft = ReturnType<typeof draft>;

  /** The card the deck can miss most easily, and what it is worth. */
  function leastNeeded(
    { free }: Draft,
    allowed: (spell: Spell) => boolean = () => true,
  ) {
    let least: { spell: Spell; worth: number } | undefined;
    for (const spell of olds) {
      if (!free(spell) || !allowed(spell)) continue;
      // Fixing one thing must not break another.
      if (
        spell.fits.some(
          (index) => (counts[index] ?? 0) <= (goals[index]?.goal.min ?? 0),
        )
      )
        continue;
      const value = worth(spell, bench.needs(spell.fits));
      if (!least || value < least.worth) least = { spell, worth: value };
    }
    return least;
  }

  /** Mind Stone draws a card, but it is no answer to a lack of cards in a deck full of mana rocks. */
  function isMoreOfEnough({ fits }: Spell, welcome: readonly number[]) {
    return fits.some((index) => {
      const entry = goals[index];
      return (
        entry &&
        !welcome.includes(index) &&
        !entry.part &&
        entry.label !== "threat" &&
        (counts[index] ?? 0) >= entry.goal.aim
      );
    });
  }

  /** The best card to add, or to play `instead` of another. */
  function best(
    { free, affordable }: Draft,
    allowed: (spell: Spell) => boolean,
    { instead, target }: { instead?: Spell; target?: number } = {},
  ) {
    const freed = instead ? bench.cents(instead.id) : 0;
    const without = instead?.fits ?? [];
    const welcome = target === undefined ? without : [...without, target];
    for (const index of without) counts[index] = (counts[index] ?? 0) - 1;
    const needs = bench.needs();
    let top: { spell: Spell; worth: number } | undefined;
    for (const spell of news) {
      if (
        !free(spell) ||
        !allowed(spell) ||
        !affordable(spell, freed) ||
        isMoreOfEnough(spell, welcome)
      )
        continue;
      const value = bench.scoreNow(spell, needs, bench.expensive);
      if (!top || value > top.worth) top = { spell, worth: value };
    }
    for (const index of without) counts[index] = (counts[index] ?? 0) + 1;
    return top;
  }

  function moreOf(target: number) {
    const entry = goals[target];
    if (!entry) return undefined;
    const from = counts[target] ?? 0;
    const changes = draft();
    // Halfway to the aim is enough to stop being a problem. The rest is a matter of taste.
    const enough = Math.ceil((entry.goal.min + entry.goal.aim) / 2);
    const wanted = Math.min(MOST_CHANGES, enough - from);
    for (let n = 0; n < wanted; n++) {
      const share = mostToSpend(Math.max(0, changes.money()), wanted - n);
      const least = leastNeeded(changes, ({ fits }) => !fits.includes(target));
      if (!least) break;
      const next = best(
        changes,
        ({ id, fits }) =>
          fits.includes(target) &&
          bench.cents(id) <= share + bench.cents(least.spell.id),
        { instead: least.spell, target },
      );
      if (!next || next.worth - least.worth < LEAST_GAIN) break;
      changes.cut(least.spell);
      changes.add(next.spell);
    }
    return finish(changes, () => ({
      kind: "goal",
      goal: entry.label,
      from,
      to: counts[target] ?? 0,
      aim: entry.goal.aim,
    }));
  }

  function cheaperToCast() {
    const changes = draft();
    for (let n = 0; n < MOST_CHANGES; n++) {
      const least = leastNeeded(changes, ({ cost }) => cost >= HEAVY);
      if (!least) break;
      const next = best(
        changes,
        ({ cost, fits }) => cost <= LIGHT && fits.length > 0,
        { instead: least.spell },
      );
      if (!next || next.worth - least.worth < LEAST_GAIN) break;
      changes.cut(least.spell);
      changes.add(next.spell);
    }
    return finish(changes, (before, after) => ({
      kind: "curve",
      from: before.averageManaValue,
      to: after.averageManaValue,
    }));
  }

  /** Replaces the dearest cards with ones that do the same job for far less. */
  function cheaperToBuy() {
    const changes = draft();
    const dearest = olds
      .filter(({ id }) => bench.cents(id) > 0)
      .sort((a, b) => bench.cents(b.id) - bench.cents(a.id));
    for (const old of dearest) {
      if (changes.money() >= 0 || changes.cuts.length === MOST_CHANGES) break;
      const jobs = old.fits;
      const next = best(
        changes,
        ({ id, fits }) =>
          bench.cents(id) <= bench.cents(old.id) * MUCH_CHEAPER &&
          jobs.filter((job) => fits.includes(job)).length * 2 >= jobs.length,
        { instead: old },
      );
      if (!next) continue;
      changes.cut(old);
      changes.add(next.spell);
    }
    return finish(changes, (before, after) => ({
      kind: "budget",
      from: before.toBuy,
      to: after.toBuy,
      budget: limits.budgetUsd ?? 0,
    }));
  }

  /** The deck's colors and how many lands make each. */
  function landSources() {
    const shares = colorShares(startSpells, commanders, identity);
    const sources = new Map<Color, number>();
    let duals = 0;
    const deckLands = known(
      new Map(deck.cards.map((c) => [c.oracleId, c.quantity])),
      cards,
    ).filter(({ card }) => isLand(card));
    for (const { card, quantity } of deckLands) {
      const colors = colorsGiven(card, identity, basics);
      if (colors.length > 1) duals += quantity;
      for (const color of colors)
        sources.set(color, (sources.get(color) ?? 0) + quantity);
    }
    return { shares, sources, duals };
  }

  function moreLands(least: number) {
    const from = now.mana.lands;
    const changes = draft();
    const wanted = Math.min(
      MOST_CHANGES,
      least - from - now.mana.spellsWithLandBack,
    );
    for (let n = 0; n < wanted; n++) {
      const old =
        leastNeeded(changes, ({ cost }) => cost > LIGHT) ??
        leastNeeded(changes);
      if (!old) break;
      changes.cut(old.spell);
    }
    const { shares, sources, duals } = landSources();
    let left = changes.cuts.length;
    let room = bench.mostSpecialLands - duals;
    const present = new Set(deck.cards.map((c) => c.oracleId));
    for (const { id, card, colors, sets } of bench.rankLands(shares)) {
      if (left === 0 || room <= 0) break;
      const most = mostToSpend(Math.max(0, changes.money()), left);
      if (present.has(id) || bench.cents(id) > most || !bench.fitsBracket(id))
        continue;
      changes.adds.push({
        card,
        quantity: 1,
        reasons: [{ kind: "land", colors }, ...bench.generalReasons(id, sets)],
      });
      changes.spend(bench.cents(id));
      for (const color of colors)
        sources.set(color, (sources.get(color) ?? 0) + 1);
      left--;
      room--;
    }
    for (const { oracleId, quantity } of splitBasics(
      left,
      basics,
      shares,
      sources,
    )) {
      const card = cards.get(oracleId);
      if (card)
        changes.adds.push({
          card,
          quantity,
          reasons: [{ kind: "basic_land" }],
        });
    }
    return finish(changes, (before, after) => ({
      kind: "more_lands",
      from: before.lands,
      to: after.lands,
    }));
  }

  function fewerLands(most: number) {
    const changes = draft();
    const { shares, sources } = landSources();
    const spare = new Map(
      basics.map(({ card: { oracleId } }) => {
        const copies =
          deck.cards.find((c) => c.oracleId === oracleId)?.quantity ?? 0;
        const locked =
          constraints.find(
            (c) => c.oracleId === oracleId && c.kind === "require",
          )?.quantity ?? 0;
        // One stays for cards that search for it.
        return [oracleId, copies - Math.max(1, locked)];
      }),
    );
    const gone = new Map<string, number>();
    const wanted = Math.min(MOST_CHANGES, now.mana.lands - most);
    for (let n = 0; n < wanted; n++) {
      // The color with the most lands for what it costs.
      const [plenty] = basics
        .filter(({ card }) => (spare.get(card.oracleId) ?? 0) > 0)
        .map(({ card, color }) => ({
          card,
          color,
          perShare:
            color === "C"
              ? 0
              : (sources.get(color) ?? 0) / Math.sqrt(shares.get(color) || 1),
        }))
        .sort((a, b) => b.perShare - a.perShare);
      const next = plenty && best(changes, ({ fits }) => fits.length > 0);
      if (!next) break;
      const id = plenty.card.oracleId;
      spare.set(id, (spare.get(id) ?? 0) - 1);
      gone.set(id, (gone.get(id) ?? 0) + 1);
      if (plenty.color !== "C")
        sources.set(plenty.color, (sources.get(plenty.color) ?? 0) - 1);
      changes.add(next.spell);
    }
    for (const [id, quantity] of gone) {
      const card = cards.get(id);
      if (card) changes.cuts.push({ card, quantity, reasons: [] });
    }
    return finish(changes, (before, after) => ({
      kind: "fewer_lands",
      from: before.lands,
      to: after.lands,
    }));
  }

  function numbersOf(next: CommanderDeck): DeckNumbers {
    const { mana } = judgeDeck(input, next, identity);
    return {
      lands: mana.lands,
      averageManaValue: mana.averageManaValue,
      fourLands: mana.landDrops.find(({ turn }) => turn === 4)?.chance ?? 0,
      colors: mana.colors.map(({ color, lands }) => ({ color, lands })),
      toBuy: sum(
        [
          ...next.commanders.map((oracleId) => ({ oracleId, quantity: 1 })),
          ...next.cards,
        ].map(({ oracleId, quantity }) => {
          const card = cards.get(oracleId);
          if (!card || isBasicLand(card)) return 0;
          const missing = quantity - (supply.owned?.get(oracleId) ?? 0);
          return Math.max(0, missing) * (supply.usd.get(oracleId) ?? 0);
        }),
      ),
    };
  }

  function finish(
    { cuts, adds }: Draft,
    aimOf: (before: DeckNumbers, after: DeckNumbers) => PackageAim,
  ): Package | undefined {
    const copies = sum(cuts.map(({ quantity }) => quantity));
    if (
      copies < FEWEST_CHANGES ||
      copies !== sum(adds.map(({ quantity }) => quantity))
    )
      return undefined;
    let next = deck;
    for (const { card, quantity } of cuts)
      next = withCopies(next, card.oracleId, (n) => n - quantity);
    for (const { card, quantity } of adds)
      next = withCopies(next, card.oracleId, (n) => n + quantity);
    if (countErrors(next, cards) > errors) return undefined;
    const before = numbersOf(deck);
    const after = numbersOf(next);
    return {
      aim: aimOf(before, after),
      cuts,
      adds: adds.map((add) => ({
        ...add,
        owned: (supply.owned?.get(add.card.oracleId) ?? 0) > 0,
        usd: supply.usd.get(add.card.oracleId) ?? null,
      })),
      before,
      after,
      goals: goals.flatMap(({ label, goal }, index) => {
        const from = start[index] ?? 0;
        const to = counts[index] ?? 0;
        return from === to ? [] : [{ goal: label, from, to, aim: goal.aim }];
      }),
      ...compare(next),
    };
  }
}
