import { describe, expect, it } from "vitest";
import type { RulesCard } from "../commander/types.ts";
import { analyzeRoles, rolesOf } from "./card-roles.ts";

const card = (oracleId: string, typeLine: string, manaValue = 0) =>
  ({
    oracleId,
    name: oracleId,
    layout: "normal",
    manaValue,
    colorIdentity: [],
    keywords: [],
    legalities: {},
    faces: [{ typeLine, manaCost: "", oracleText: "" }],
  }) satisfies RulesCard;

it.each([
  [["mana-rock"], ["ramp"]],
  [["ritual", "ramp"], ["burst_mana"]],
  [["cantrip", "pure-draw"], ["card_selection"]],
  [
    ["sweeper", "spot-removal"],
    ["spot_removal", "sweeper"],
  ],
  [["extra-turn"], []],
  [[], []],
])("reads roles from %j", (tags, roles) => {
  expect(rolesOf(tags)).toEqual(roles);
});

describe("analyzeRoles", () => {
  const cards = new Map(
    [
      card("Leader", "Legendary Creature", 9),
      card("Rock", "Artifact", 2),
      card("Wrath", "Sorcery", 4),
      card("New", "Creature", 3),
      card("Forest", "Basic Land — Forest"),
    ].map((c) => [c.oracleId, c]),
  );
  const tags = new Map([
    ["Leader", ["spot-removal"]],
    ["Rock", ["mana-rock"]],
    ["Wrath", ["sweeper", "overrun"]],
  ]);
  const analyze = (list: Record<string, number>) =>
    analyzeRoles(
      {
        commanders: ["Leader"],
        cards: Object.entries(list).map(([oracleId, quantity]) => ({
          oracleId,
          quantity,
        })),
      },
      cards,
      tags,
    );

  it("counts copies, with goals first", () => {
    const { roles, untagged, suggestedLands } = analyze({
      Rock: 3,
      Wrath: 1,
      New: 2,
      Forest: 5,
      gone: 1,
    });
    expect(roles.map(({ role, count }) => [role, count])).toEqual([
      ["ramp", 3],
      ["card_draw", 0],
      ["spot_removal", 1],
      ["sweeper", 1],
      ["finisher", 1],
    ]);
    expect(roles[0]).toMatchObject({ cards: ["Rock"], goal: { aim: 10 } });
    expect(untagged).toEqual(["New"]);
    expect(suggestedLands).toBeUndefined();
  });

  it("suggests lands from the average cost and cheap ramp", () => {
    // 31.42 + 3.13 × (10×2 + 50×4)/60 − 0.28 × 10 = 40.1. The commander does not count.
    expect(analyze({ Rock: 10, Wrath: 50, Forest: 39 }).suggestedLands).toEqual(
      { min: 37, max: 40 },
    );
  });
});
