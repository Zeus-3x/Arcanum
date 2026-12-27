import * as fc from "fast-check";
import { expect, it } from "vitest";
import { THEME_IDS } from "../analysis/themes.ts";
import type { CommanderDeck, RulesCard } from "../commander/types.ts";
import { validateCommanderDeck } from "../commander/validate.ts";
import { brokenConstraints, type CardConstraint } from "../constraints.ts";
import { withCopies } from "../edit-deck.ts";
import { buildDeck } from "./build-deck.ts";
import { findWeakCards } from "./find-weak-cards.ts";
import { guideBuild } from "./guide-build.ts";
import { suggestPackages } from "./suggest-packages.ts";
import { suggestSwaps } from "./suggest-swaps.ts";
import type { BuildInput, Candidate } from "./workbench.ts";

/** Cards of many kinds, some of them no good for the deck at all. */
const KINDS: [string, number, string, string, string[]][] = [
  ["Beast", 30, "Creature — Beast", "{2}{G}", []],
  ["Giant", 12, "Creature — Giant", "{5}{R}{R}", []],
  ["Rock", 20, "Artifact", "{2}", ["mana-rock", "ramp"]],
  ["Study", 20, "Sorcery", "{1}{R}", ["pure-draw"]],
  ["Bolt", 20, "Instant", "{1}{R}", ["spot-removal"]],
  ["Storm", 10, "Sorcery", "{3}{R}", ["sweeper"]],
  ["Search", 8, "Sorcery", "{1}{G}", ["tutor"]],
  ["Misfit", 8, "Enchantment", "{6}{G}", ["typal-merfolk"]],
  ["Dual", 15, "Land", "", []],
];
const card = (
  oracleId: string,
  typeLine: string,
  manaCost: string,
  oracleText: string,
): RulesCard => {
  const symbols = [...manaCost.matchAll(/\{(.)\}/g)].map(([, s]) => s ?? "");
  return {
    oracleId,
    name: oracleId,
    layout: "normal",
    manaValue: symbols.reduce((sum, s) => sum + (Number(s) || 1), 0),
    colorIdentity: oracleText
      ? ["R", "G"]
      : (["R", "G"] as const).filter((color) => symbols.includes(color)),
    keywords: [],
    legalities: { commander: "legal" },
    releasedAt: "2010-01-01",
    faces: [{ typeLine, manaCost, oracleText, power: "3" }],
  };
};
const BOSS = card("Boss", "Legendary Creature — Goblin", "{R}{G}", "");
const pool: Candidate[] = [
  ...KINDS.flatMap(([name, count, type, cost, tags]) =>
    Array.from({ length: count }, (_, n) => ({
      card: card(
        `${name} ${n}`,
        type,
        cost,
        type === "Land" ? "{T}: Add {R} or {G}." : "",
      ),
      tags,
      sets: 1 + ((n * 7) % 30),
      commanderSets: n % 4,
    })),
  ),
  ...(["Mountain", "Forest"] as const).map((name) => ({
    card: {
      ...card(name, `Basic Land — ${name}`, "", ""),
      colorIdentity: [name === "Mountain" ? ("R" as const) : ("G" as const)],
    },
    tags: [],
    sets: 90,
    commanderSets: 20,
  })),
];
const names = pool.map(({ card }) => card.oracleId);
const isBasic = (id: string) => id === "Mountain" || id === "Forest";
const cards = new Map(
  [BOSS, ...pool.map((each) => each.card)].map((each) => [each.oracleId, each]),
);

/** A deck to start from, with locks and exclusions that do not contradict each other. */
const requests = fc
  .record({
    order: fc.shuffledSubarray(names, { minLength: 40, maxLength: 60 }),
    locked: fc.nat(25),
    excluded: fc.nat(15),
    present: fc.nat(20),
    basics: fc.integer({ min: 1, max: 12 }),
    bracket: fc.option(fc.integer({ min: 1, max: 5 }), { nil: undefined }),
    theme: fc.option(fc.constantFrom(...THEME_IDS), { nil: undefined }),
    budgetUsd: fc.option(fc.integer({ min: 5, max: 200 }), { nil: undefined }),
    noBasics: fc.integer({ min: 0, max: 7 }).map((n) => n === 0),
    pairs: fc.array(fc.tuple(fc.constantFrom(...names), fc.nat(100)), {
      maxLength: 12,
    }),
  })
  .map(
    ({
      order: all,
      locked,
      excluded,
      present,
      basics,
      noBasics,
      pairs,
      ...rest
    }) => {
      let order = all;
      if (noBasics)
        order = [
          ...order.slice(0, locked).filter((id) => !isBasic(id)),
          ...["Mountain", "Forest"],
          ...order.slice(locked).filter((id) => !isBasic(id)),
        ];
      const copies = (oracleId: string) => ({
        oracleId,
        quantity: isBasic(oracleId) ? basics : 1,
      });
      const locks = order.slice(0, locked).map(copies);
      const out = order.slice(locked, locked + excluded);
      const others = order.slice(40, 40 + present).map(copies);
      const constraints: CardConstraint[] = [
        ...locks.map((lock) => ({ ...lock, kind: "require" as const })),
        ...out.map((oracleId) => ({
          oracleId,
          kind: "exclude" as const,
          quantity: 1,
        })),
      ];
      const combos = pairs.flatMap(([a, n]) => {
        const b = names[n % names.length] ?? a;
        return a === b ? [] : [[a, b] as [string, string]];
      });
      const input: BuildInput = {
        deck: {
          commanders: ["Boss"],
          cards: others,
          ...(rest.theme && { theme: rest.theme }),
        },
        constraints,
        limits: {
          ...(rest.bracket && { bracket: rest.bracket }),
          ...(rest.budgetUsd && { budgetUsd: rest.budgetUsd }),
        },
        cards,
        tagsOf: new Map(pool.map(({ card, tags }) => [card.oracleId, tags])),
        candidates: pool,
        supply: {
          usd: new Map([...cards.keys()].map((id, n) => [id, (n % 9) / 4])),
          owned: null,
        },
        twoCardCombos: combos,
        combos: combos.map((pair, n) => ({
          id: String(n),
          cards: pair,
          results: ["Infinite damage"],
          mana: "",
          prerequisites: "",
        })),
      };
      return input;
    },
  );

const broken = (deck: CommanderDeck, { constraints }: BuildInput) =>
  brokenConstraints(deck, constraints, (id) => id);
const sizeOf = (deck: CommanderDeck) =>
  deck.cards.reduce((sum, { quantity }) => sum + quantity, 0);

/** Trades useful cards that are free to go for poor ones, so that there is something to improve. */
function worsen(deck: CommanderDeck, kindOf: ReadonlyMap<string, string>) {
  const poor = names.filter(
    (id) =>
      /^(Giant|Misfit)/.test(id) &&
      !kindOf.has(id) &&
      !deck.cards.some((each) => each.oracleId === id),
  );
  let next = deck;
  for (const { oracleId } of deck.cards)
    if (/^(Rock|Study|Bolt)/.test(oracleId) && !kindOf.has(oracleId)) {
      const worse = poor.pop();
      if (!worse) break;
      next = withCopies(
        withCopies(next, oracleId, () => 0),
        worse,
        () => 1,
      );
    }
  return next;
}

/** Trades cards that are free to go for Mountains, and locks nearly all of those. */
function flood(input: BuildInput): BuildInput {
  const locks = new Set(input.constraints.map(({ oracleId }) => oracleId));
  if (
    input.constraints.some((c) => c.kind === "exclude" && isBasic(c.oracleId))
  )
    return input;
  const spells = input.deck.cards.filter(
    ({ oracleId }) => /^(Beast|Giant)/.test(oracleId) && !locks.has(oracleId),
  );
  let { deck } = input;
  for (const { oracleId } of spells.slice(0, 12)) {
    deck = withCopies(deck, oracleId, () => 0);
    deck = withCopies(deck, "Mountain", (n) => n + 1);
  }
  const mountains =
    deck.cards.find(({ oracleId }) => oracleId === "Mountain")?.quantity ?? 0;
  return {
    ...input,
    deck,
    constraints: [
      ...input.constraints.filter(({ oracleId }) => oracleId !== "Mountain"),
      { oracleId: "Mountain", kind: "require", quantity: mountains - 1 },
    ],
  };
}

/** Takes each suggested improvement, and returns how many there were. */
function checkPackages(input: BuildInput): number {
  expect(broken(input.deck, input)).toEqual([]);
  const packages = suggestPackages(input);
  for (const { cuts, adds } of packages) {
    let next = input.deck;
    for (const { card, quantity } of cuts)
      next = withCopies(next, card.oracleId, (n) => n - quantity);
    for (const { card, quantity } of adds)
      next = withCopies(next, card.oracleId, (n) => n + quantity);
    expect(broken(next, input)).toEqual([]);
    expect(sizeOf(next)).toBe(sizeOf(input.deck));
  }
  return packages.length;
}

it("keeps every lock and exclusion in whatever it builds or suggests", async () => {
  let full = 0;
  let packages = 0;
  let floods = 0;
  let weak = 0;
  await fc.assert(
    fc.property(requests, (input) => {
      const kindOf = new Map(
        input.constraints.map(({ oracleId, kind }) => [oracleId, kind]),
      );
      const guide = guideBuild(input);
      const built = buildDeck(input);
      expect(guide.ok).toBe(built.ok);
      if (!built.ok || !guide.ok) return;
      for (const option of guide.options)
        expect(kindOf.get(option.card.oracleId)).toBeUndefined();

      const { deck } = built;
      full++;
      expect(broken(deck, input)).toEqual([]);
      expect(sizeOf(deck)).toBe(99);
      expect(validateCommanderDeck(deck, cards).status).toBe("legal");
      for (const { oracleId, quantity } of input.deck.cards)
        expect(
          deck.cards.find((each) => each.oracleId === oracleId)?.quantity ?? 0,
        ).toBeGreaterThanOrEqual(quantity);

      const worse = worsen(deck, kindOf);
      expect(broken(worse, input)).toEqual([]);
      const finished = { ...input, deck: worse };
      packages += checkPackages(finished);
      floods += checkPackages(flood(finished));
      for (const { card, better } of findWeakCards(finished)) {
        weak++;
        const without = withCopies(worse, card.oracleId, (n) => n - 1);
        const next = withCopies(without, better.card.oracleId, (n) => n + 1);
        expect(broken(next, input)).toEqual([]);
      }
      for (const { oracleId, quantity } of worse.cards.slice(0, 12)) {
        const found = suggestSwaps(finished, oracleId);
        if (kindOf.get(oracleId) === "require" && quantity === 1)
          expect(found).toMatchObject({ ok: false });
        else if (found.ok)
          for (const { card } of found.swaps)
            expect(kindOf.get(card.oracleId)).toBeUndefined();
      }
    }),
    { numRuns: 60 },
  );
  // Otherwise the checks above prove little.
  expect(full).toBeGreaterThan(30);
  expect(packages).toBeGreaterThan(30);
  expect(floods).toBeGreaterThan(30);
  expect(weak).toBeGreaterThan(10);
}, 60_000);
