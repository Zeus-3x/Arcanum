import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Color, RulesCard } from "../commander/types.ts";
import { canSearchFor, landColors } from "./land-colors.ts";
import {
  analyzeMana,
  colorChance,
  landDropChance,
  landsForGoal,
} from "./mana.ts";

function card(
  name: string,
  typeLine: string,
  oracleText = "",
  manaCost = "",
  manaValue = 0,
): RulesCard {
  return {
    oracleId: name,
    name,
    layout: "normal",
    manaValue,
    colorIdentity: [],
    keywords: [],
    legalities: {},
    faces: [{ typeLine, manaCost, oracleText }],
  };
}
const FOREST = card("Forest", "Basic Land — Forest");
const PLAINS = card("Plains", "Basic Land — Plains");
const TEMPLE_GARDEN = card("Temple Garden", "Land — Forest Plains");
const HEATH = card(
  "Windswept Heath",
  "Land",
  "{T}, Pay 1 life, Sacrifice this land: Search your library for a Forest or Plains card, put it onto the battlefield, then shuffle.",
);
const WILDS = card(
  "Evolving Wilds",
  "Land",
  "{T}, Sacrifice this land: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.",
);

describe("land colors", () => {
  const read = (land: RulesCard, identity: Color[] = ["G", "W"]) => {
    const { always, sometimes } = landColors(land, identity);
    return [[...always].sort().join(""), [...sometimes].sort().join("")];
  };
  it.each([
    ["basic land types", TEMPLE_GARDEN, "GW", ""],
    ["two choices", card("x", "Land", "{T}: Add {B} or {R}."), "BR", ""],
    [
      "the commander's colors",
      card(
        "Command Tower",
        "Land",
        "{T}: Add one mana of any color in your commander's color identity.",
      ),
      "GW",
      "",
    ],
    [
      "a limit on spending",
      card(
        "Unclaimed Territory",
        "Land",
        "{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a creature spell of the chosen type.",
      ),
      "C",
      "BGRUW",
    ],
    [
      "mana made by a token",
      card(
        "Anomaly",
        "Land",
        '{T}: Add {C}.\n{4}: Create a land token with "{T}: Add one mana of any color."',
      ),
      "C",
      "",
    ],
    [
      "a counter that is not mana",
      card("Saga", "Land", "After your draw step, add a lore counter."),
      "",
      "",
    ],
    [
      "a type given to every land",
      card(
        "Urborg",
        "Legendary Land",
        "Each land is a Swamp in addition to its other land types.",
      ),
      "B",
      "",
    ],
  ])("reads %s", (_, land, always, sometimes) => {
    expect(read(land)).toEqual([always, sometimes]);
  });

  it("knows what fetch lands can find", () => {
    expect(canSearchFor(HEATH, TEMPLE_GARDEN)).toBe(true);
    expect(canSearchFor(HEATH, card("Island", "Basic Land — Island"))).toBe(
      false,
    );
    expect(canSearchFor(WILDS, PLAINS)).toBe(true);
    expect(canSearchFor(WILDS, TEMPLE_GARDEN)).toBe(false);
    expect(canSearchFor(FOREST, PLAINS)).toBe(false);
  });
});

// Expected values come from an independent Python script, which was itself checked by shuffling.
describe("odds", () => {
  it.each([
    [33, 3, 0.835],
    [37, 3, 0.893],
    [37, 4, 0.74],
    [37, 5, 0.561],
    [41, 5, 0.67],
  ])("%i lands, a land every turn to turn %i", (lands, turn, chance) => {
    expect(landDropChance(99, lands, turn)).toBeCloseTo(chance, 3);
  });

  it.each([
    [1, 1, 20, 23],
    [1, 2, 16, 19],
    [2, 2, 28, 31],
    [2, 3, 24, 26],
    [3, 5, 24, 26],
  ])("%i symbols on turn %i", (symbols, turn, at85, at90) => {
    expect(landsForGoal(99, 37, symbols, turn, 0.85)).toBe(at85);
    expect(landsForGoal(99, 37, symbols, turn, 0.9)).toBe(at90);
  });

  it("works for every number of lands", () => {
    let before = 0;
    for (let lands = 0; lands <= 99; lands++) {
      const chance = landDropChance(99, lands, 4);
      expect(chance).toBeGreaterThanOrEqual(before - 1e-12);
      before = chance;
    }
    expect(before).toBeCloseTo(1, 12);
  });

  it("never gets worse with another land of the color", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 60 }),
        fc.integer({ min: 0, max: 59 }),
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 10 }),
        (lands, sources, symbols, turn) => {
          fc.pre(sources < lands);
          const chance = colorChance(99, lands, sources, symbols, turn);
          const more = colorChance(99, lands, sources + 1, symbols, turn);
          expect(more).toBeGreaterThanOrEqual(chance - 1e-12);
          expect(more).toBeLessThanOrEqual(1 + 1e-12);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("analyzeMana", () => {
  const commander = card("Leader", "Legendary Creature", "", "{2}{G}{W}", 4);
  const spell = card("Knight", "Creature", "", "{W}{W}", 2);
  const hybrid = card("Hybrid", "Creature", "", "{G/W}{2/U}", 3);
  const cards = new Map(
    [commander, spell, hybrid, FOREST, PLAINS, HEATH, WILDS].map((c) => [
      c.oracleId,
      c,
    ]),
  );
  const analyze = (list: Record<string, number>) =>
    analyzeMana(
      {
        commanders: ["Leader"],
        cards: Object.entries(list).map(([oracleId, quantity]) => ({
          oracleId,
          quantity,
        })),
      },
      cards,
      ["W", "G"],
    );

  it("counts the curve, lands and colors", () => {
    const mana = analyze({
      Knight: 2,
      Hybrid: 1,
      Forest: 4,
      Plains: 3,
      "Windswept Heath": 1,
      "Evolving Wilds": 1,
    });
    expect(mana.lands).toBe(9);
    expect(mana.curve).toEqual([0, 0, 2, 1, 1, 0, 0, 0]);
    expect(mana.averageManaValue).toBe(11 / 4);
    expect(mana.colors.map(({ color, lands }) => [color, lands])).toEqual([
      ["W", 5],
      ["G", 6],
    ]);
    // Not 100 cards yet.
    expect(mana.landDrops).toEqual([]);
    expect(mana.colors.some(({ hardest }) => hardest)).toBe(false);
  });

  it("names the spell furthest from its goal", () => {
    const mana = analyze({ Knight: 62, Forest: 20, Plains: 17 });
    const [white, green] = mana.colors;
    expect(white?.hardest).toMatchObject({
      oracleId: "Knight",
      symbols: 2,
      turn: 2,
      goal: 0.9,
      landsForGoal: 31,
    });
    expect(white?.hardest?.chance).toBeLessThan(0.7);
    expect(green?.hardest).toMatchObject({ oracleId: "Leader", turn: 4 });
  });

  it("copes with an empty deck and unknown cards", () => {
    const mana = analyzeMana(
      { commanders: [], cards: [{ oracleId: "gone", quantity: 1 }] },
      cards,
      [],
    );
    expect(mana).toMatchObject({ lands: 0, averageManaValue: 0, colors: [] });
  });

  it("says so when no number of lands is enough", () => {
    const mana = analyze({ Knight: 98, Plains: 1 });
    expect(mana.colors[0]?.hardest?.chance).toBe(0);
    expect(mana.colors[0]?.hardest).not.toHaveProperty("landsForGoal");
  });
});
