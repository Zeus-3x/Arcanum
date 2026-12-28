import { type CommanderDeck, copiesOf, THEME_IDS } from "@arcanum/core";
import { cardTags, combos, createDeck, loadDeck, localUser } from "@arcanum/db";
import {
  addTestCatalog,
  cardId,
  createTestDatabase,
} from "@arcanum/db/testing";
import * as fc from "fast-check";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { DeckView } from "./deck-view.ts";
import { type DeckEdit, editDeck } from "./edit-deck.ts";
import { exportDeck, readBackup } from "./export-deck.ts";
import { findDeckCombos } from "./find-combos.ts";
import { findGuide, findPackages, findSwaps, findWeak } from "./find-swaps.ts";

const database = await createTestDatabase();
const { db } = database;
afterAll(() => database.close());

const LEADERS = ["Boss", "Queen"];
const SPELLS = Array.from({ length: 40 }, (_, n) => `Relic ${n}`);
const TAGS = [["ramp"], ["pure-draw"], ["spot-removal"], ["sweeper"], []];
const ids = [...LEADERS, ...SPELLS, "Mountain"].map((name) => cardId(name));
let ownerId: string;

beforeAll(async () => {
  await addTestCatalog(db, [
    ...LEADERS.map((name) => ({
      name,
      typeLine: "Legendary Creature — Goblin",
      colors: ["R"],
    })),
    ...SPELLS.map((name, n) => ({ name, manaValue: n % 7, usd: `${n % 5}.5` })),
    { name: "Mountain", typeLine: "Basic Land — Mountain", colors: ["R"] },
  ]);
  await db.insert(cardTags).values(
    SPELLS.map((name, n) => ({
      oracleId: cardId(name),
      tags: TAGS[n % TAGS.length] ?? [],
    })),
  );
  await db.insert(combos).values(
    Array.from({ length: 20 }, (_, n) => ({
      id: String(n),
      cards: [`Relic ${n}`, `Relic ${n + 1}`, `Relic ${n + 20}`]
        .slice(0, n % 2 ? 2 : 3)
        .map((name) => cardId(name)),
      commanders: [],
      needs: [],
      identity: "C",
      results: ["Infinite damage"],
      mana: "",
      prerequisites: "",
      steps: "",
    })),
  );
  ownerId = await localUser(db);
});

const anyCard = fc.constantFrom(...ids);
const some = fc.array(
  fc.record({ oracleId: anyCard, quantity: fc.integer({ min: 1, max: 2 }) }),
  { minLength: 1, maxLength: 3 },
);
const is = <T extends string>(type: T) => fc.constant(type);
/** Every kind of edit there is. A new one does not compile until it is added here. */
const edits: {
  [T in DeckEdit["type"]]: fc.Arbitrary<Extract<DeckEdit, { type: T }>>;
} = {
  change: fc.record({
    type: is("change"),
    oracleId: anyCard,
    by: fc.integer({ min: -3, max: 3 }),
  }),
  version: fc.record({
    type: is("version"),
    oracleId: anyCard,
    printingId: fc.constant(null),
  }),
  remove: fc.record({ type: is("remove"), oracleId: anyCard }),
  swap: fc.record({ type: is("swap"), oracleId: anyCard, for: anyCard }),
  package: fc.record({
    type: is("package"),
    cuts: some,
    adds: some.map((cards) => cards.map((card) => ({ ...card, reasons: [] }))),
  }),
  commanders: fc.record({
    type: is("commanders"),
    oracleIds: fc.constantFrom(
      ...LEADERS.map((name) => [cardId(name)]),
      [] as string[],
    ),
    replace: fc.boolean(),
  }),
  chooseColor: fc.record({
    type: is("chooseColor"),
    oracleId: anyCard,
    color: fc.constantFrom("R" as const, "G" as const),
  }),
  lock: fc.record({
    type: is("lock"),
    oracleId: anyCard,
    quantity: fc.integer({ min: 1, max: 2 }),
  }),
  exclude: fc.record({ type: is("exclude"), oracleId: anyCard }),
  unlock: fc.record({ type: is("unlock"), oracleId: anyCard }),
  companion: fc.record({
    type: is("companion"),
    oracleId: fc.option(anyCard),
  }),
  theme: fc.record({
    type: is("theme"),
    theme: fc.constantFrom(null, ...THEME_IDS),
  }),
  limits: fc.record({
    type: is("limits"),
    limits: fc.record({ bracket: fc.integer({ min: 1, max: 5 }) }),
  }),
  build: fc.record({ type: is("build") }),
  undo: fc.record({ type: is("undo") }),
  restore: fc.record({
    type: is("restore"),
    version: fc.integer({ min: 1, max: 12 }),
  }),
  rename: fc.record({ type: is("rename"), name: is("New name") }),
};
const TOOLS = ["guide", "swaps", "weak", "packages", "combos"] as const;
type Tool = (typeof TOOLS)[number];
/** Anything a player can do, and taking the first advice of each tool. */
const steps: fc.Arbitrary<DeckEdit | { advice: Tool }> = fc.oneof(
  ...Object.values(edits),
  ...TOOLS.map((advice) => fc.constant({ advice })),
);

/** The first thing a tool suggests, as the edit its button sends. */
async function advice(
  tool: Tool,
  deck: DeckView,
): Promise<DeckEdit | undefined> {
  const at = [db, ownerId, deck.id] as const;
  switch (tool) {
    case "guide": {
      const found = await findGuide(...at, { skip: [] });
      const option = "options" in found ? found.options[0] : undefined;
      return (
        option && { type: "change", oracleId: option.card.oracleId, by: 1 }
      );
    }
    case "swaps": {
      // Locked cards and basic lands get no suggestions.
      const fixed = [
        cardId("Mountain"),
        ...deck.constraints.map((constraint) => constraint.oracleId),
      ];
      const oracleId = deck.content.cards.find(
        (card) => !fixed.includes(card.oracleId),
      )?.oracleId;
      if (!oracleId) return undefined;
      const found = await findSwaps(...at, oracleId);
      const swap = "swaps" in found ? found.swaps[0] : undefined;
      return swap && { type: "swap", oracleId, for: swap.card.oracleId };
    }
    case "weak": {
      const found = await findWeak(...at);
      const weak = "weak" in found ? found.weak[0] : undefined;
      return (
        weak && {
          type: "swap",
          oracleId: weak.oracleId,
          for: weak.better.card.oracleId,
        }
      );
    }
    case "packages": {
      const found = await findPackages(...at);
      const change = "packages" in found ? found.packages[0] : undefined;
      return (
        change && {
          type: "package",
          cuts: change.cuts.map(({ oracleId, quantity }) => ({
            oracleId,
            quantity,
          })),
          adds: change.adds.map(({ card, quantity, reasons }) => ({
            oracleId: card.oracleId,
            quantity,
            reasons,
          })),
        }
      );
    }
    case "combos": {
      const found = await findDeckCombos(...at);
      const part = "almost" in found ? found.almost[0] : undefined;
      return part && { type: "change", oracleId: part.card.oracleId, by: 1 };
    }
  }
}

/** Always tried too, as random steps can miss what is checked at the end. */
const USUAL: (DeckEdit | { advice: Tool })[] = [
  { type: "lock", oracleId: cardId("Relic 1"), quantity: 1 },
  { type: "exclude", oracleId: cardId("Relic 2") },
  // Before the build, as that uses every card there is.
  { type: "change", oracleId: cardId("Relic 4"), by: 1 },
  { advice: "swaps" },
  { advice: "guide" },
  { type: "build" },
  { type: "undo" },
  // The first version that has the locked card.
  { type: "restore", version: 3 },
  // Locked, so this is refused.
  { type: "swap", oracleId: cardId("Relic 1"), for: cardId("Relic 2") },
];

const copies = (content: CommanderDeck, oracleId: string) =>
  copiesOf(content).get(oracleId) ?? 0;

it("holds every lock and exclusion through any mix of edits and advice", async () => {
  const done = new Map<string, number>();
  const count = (what: string) => done.set(what, (done.get(what) ?? 0) + 1);
  await fc.assert(
    fc.asyncProperty(
      fc.array(steps, { minLength: 8, maxLength: 25 }),
      async (list) => {
        const { id } = await createDeck(db, ownerId, "Deck");
        const send = (revision: number, edit: DeckEdit) =>
          editDeck(db, ownerId, { deckId: id, revision, edit });
        const first = await send(1, {
          type: "commanders",
          oracleIds: [cardId("Boss")],
          replace: false,
        });
        if (!first.ok) throw new Error(first.messages.join());
        let deck = first.deck;
        // Kept apart from the deck's own record, to notice if that loses something.
        const rules = new Map<string, number>();

        for (const step of list) {
          const isAdvice = "advice" in step;
          const edit = isAdvice ? await advice(step.advice, deck) : step;
          if (!edit) continue;
          const result = await send(deck.revision, edit);
          if (result.ok) {
            count(isAdvice ? step.advice : step.type);
            if (edit.type === "lock") rules.set(edit.oracleId, edit.quantity);
            if (edit.type === "exclude") rules.set(edit.oracleId, 0);
            if (edit.type === "unlock") rules.delete(edit.oracleId);
            if (edit.type === "commanders" && !edit.replace)
              for (const old of deck.content.commanders)
                expect(edit.oracleIds).toContain(old);
            deck = result.deck;
          } else {
            // Advice that cannot be taken is bad advice.
            expect(isAdvice, result.messages.join()).toBe(false);
            expect(result.messages.length).toBeGreaterThan(0);
            count("refused");
          }

          const saved = await loadDeck(db, ownerId, id);
          expect(saved.content).toEqual(deck.content);
          expect(
            new Map(
              saved.constraints.map(({ oracleId, kind, quantity }) => [
                oracleId,
                kind === "require" ? quantity : 0,
              ]),
            ),
          ).toEqual(rules);
          for (const [oracleId, quantity] of rules)
            if (quantity > 0)
              expect(copies(saved.content, oracleId)).toBeGreaterThanOrEqual(
                quantity,
              );
            else {
              expect(copies(saved.content, oracleId)).toBe(0);
              expect(saved.content.companion).not.toBe(oracleId);
            }
        }
        const saved = await loadDeck(db, ownerId, id);
        const backup = readBackup(exportDeck(saved, "backup").body);
        if ("error" in backup) throw new Error(backup.error);
        const copy = await createDeck(
          db,
          ownerId,
          "Copy",
          backup.content,
          backup.constraints,
          backup.limits,
        );
        expect(copy.constraints).toEqual(saved.constraints);
        expect(copiesOf(copy.content)).toEqual(copiesOf(saved.content));
      },
    ),
    { numRuns: 25, examples: [[USUAL]] },
  );
  // Otherwise the checks above prove little.
  for (const what of ["build", "undo", "restore", "guide", "swaps", "refused"])
    expect(done.get(what) ?? 0, what).toBeGreaterThan(0);
}, 60_000);
