import { describe, expect, it } from "vitest";
import type { RulesCard } from "../commander/types.ts";
import { analyzeRoles } from "./card-roles.ts";
import { isThemeId, THEMES, type Theme, type ThemeId } from "./themes.ts";

const card = (
  oracleId: string,
  typeLine: string,
  { manaValue = 1, oracleText = "", keywords = [] as string[] } = {},
) =>
  ({
    oracleId,
    name: oracleId,
    layout: "normal",
    manaValue,
    colorIdentity: [],
    keywords,
    legalities: {},
    faces: [{ typeLine, manaCost: "", oracleText }],
  }) satisfies RulesCard;

const list = [
  card("Leader", "Legendary Creature — Elf Druid", { manaValue: 7 }),
  card("Elf", "Creature — Elf Warrior"),
  card("Shifter", "Creature — Shapeshifter", { keywords: ["Changeling"] }),
  card("Goblin", "Creature — Goblin Warrior"),
  card("Artist", "Creature — Vampire", {
    oracleText:
      "Whenever Artist or another creature dies, target player loses 1 life.",
  }),
  card("Martyr", "Creature — Human", {
    oracleText: "When Martyr dies, draw a card.",
  }),
  card("Hammer", "Artifact — Equipment"),
  card("Bolt", "Instant"),
  card("Forest", "Basic Land — Forest"),
];
const cards = new Map(list.map((c) => [c.oracleId, c]));
const analyze = (theme: ThemeId | undefined, deck: Record<string, number>) =>
  analyzeRoles(
    {
      commanders: ["Leader"],
      cards: Object.entries(deck).map(([oracleId, quantity]) => ({
        oracleId,
        quantity,
      })),
      theme,
    },
    cards,
    new Map([["Hammer", ["gives-evasion"]]]),
  );
const parts = (theme: ThemeId, deck: Record<string, number>) =>
  analyze(theme, deck).parts.map(({ name, count }) => [name, count]);

describe("themes", () => {
  it("counts the main creature type, with changelings and the commander", () => {
    expect(parts("typal", { Elf: 2, Shifter: 1, Goblin: 1 })).toEqual([
      ["Creatures of your main type (Elf)", 4],
      ["Typal payoffs", 0],
    ]);
    expect(
      analyzeRoles(
        { commanders: [], cards: [], theme: "typal" },
        cards,
        new Map(),
      ).parts[0],
    ).toMatchObject({ name: "Creatures of your main type", count: 0 });
  });

  it("reads parts from types, text and tags", () => {
    const deck = { Artist: 1, Martyr: 1, Hammer: 2, Bolt: 3 };
    expect(parts("aristocrats", deck)[1]).toEqual(["Death payoffs", 1]);
    expect(parts("voltron", deck)).toEqual([
      ["Auras and equipment", 2],
      ["Evasion", 2],
    ]);
    expect(parts("spellslinger", deck)[0]).toEqual([
      "Instants and sorceries",
      3,
    ]);
    expect(parts("reanimator", deck)[2]?.[1]).toBe(1);
  });

  it("replaces the general goals, and the land range when it has one", () => {
    const goalsOf = (theme?: ThemeId) =>
      analyze(theme, { Bolt: 60, Forest: 39 });
    const sweepers = (theme?: ThemeId) =>
      goalsOf(theme).roles.find(({ role }) => role === "sweeper")?.goal?.aim;
    expect(sweepers()).toBe(6);
    expect(sweepers("tokens")).toBe(2);
    expect(goalsOf().parts).toEqual([]);
    expect(goalsOf("landfall").suggestedLands).toMatchObject({
      min: 38,
      max: 43,
    });
    expect(goalsOf("tokens").suggestedLands).toEqual(goalsOf().suggestedLands);
  });

  it("has goals in order", () => {
    for (const theme of Object.values<Theme>(THEMES))
      for (const { min, aim, max } of [
        ...theme.parts.map((part) => part.goal),
        ...Object.values(theme.goals),
        ...(theme.lands ? [theme.lands] : []),
      ]) {
        expect(min).toBeLessThanOrEqual(aim);
        expect(aim).toBeLessThanOrEqual(max);
      }
  });

  it("knows its own names", () => {
    expect(isThemeId("tokens")).toBe(true);
    expect(isThemeId("toString")).toBe(false);
    expect(isThemeId(null)).toBe(false);
  });
});
