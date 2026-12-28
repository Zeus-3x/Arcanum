import { expect, it } from "vitest";
import type { Color, RulesCard } from "../commander/types.ts";
import {
  type CommanderRequest,
  suggestCommanders,
} from "./suggest-commanders.ts";
import type { Candidate } from "./workbench.ts";

const card = (
  oracleId: string,
  typeLine: string,
  colorIdentity: Color[],
  tags: string[] = [],
): Candidate => ({
  card: {
    oracleId,
    name: oracleId,
    layout: "normal",
    manaValue: 3,
    colorIdentity,
    keywords: [],
    legalities: { commander: "legal" },
    faces: [{ typeLine, manaCost: "", oracleText: "" }],
  } as RulesCard,
  tags,
  sets: 1,
  commanderSets: 0,
});
const leader = (
  name: string,
  colors: Color[],
  tags: string[],
  type = "Human",
) => card(name, `Legendary Creature — ${type}`, colors, tags);

const CARDS = [
  leader("Drainer", ["B"], ["blood-artist-ability"]),
  leader("Butcher", ["B", "R"], ["sacrifice-outlet-creature"]),
  leader("Smith", ["R"], ["synergy-equipment"]),
  leader("Goblin King", ["R"], ["typal-creature", "typal-goblin"], "Goblin"),
  leader("Nobody", ["B", "R", "G"], []),
  card("Altar", "Artifact", [], ["sacrifice-outlet-creature"]),
  card("Payoff", "Creature — Vampire", ["B"], ["sacrifice-matters"]),
  card("Sword", "Artifact — Equipment", []),
  card("Raider", "Creature — Goblin", ["R"]),
  card("Plain", "Sorcery", ["G"]),
  // Without other cards, nothing would be rare.
  ...Array.from({ length: 60 }, (_, n) =>
    card(`Filler ${n}`, "Instant", ["U"]),
  ),
];
const ask = (request: Partial<CommanderRequest>, limit = 60) =>
  suggestCommanders(CARDS, { favorites: [], ...request }, limit);
const names = (request: Partial<CommanderRequest>) =>
  ask(request).map(({ oracleId }) => oracleId);

it("puts commanders that reward a card first, and says how they fit", () => {
  expect(ask({ favorites: ["Altar"] })[0]).toEqual({
    oracleId: "Drainer",
    reasons: [
      {
        kind: "card",
        oracleId: "Altar",
        links: [
          {
            plan: "sacrificing creatures",
            commander: "rewards",
            card: "supplies",
          },
        ],
        tags: [],
      },
    ],
  });
  expect(names({ favorites: ["Sword"] })[0]).toBe("Smith");
  expect(names({ favorites: ["Raider"] })[0]).toBe("Goblin King");
  // Weaker, as neither of the two gets better from the other.
  expect(
    ask({ favorites: ["Altar"] }).find((c) => c.oracleId === "Butcher"),
  ).toMatchObject({
    reasons: [{ links: [{ commander: "supplies", card: "supplies" }] }],
  });
  // Sharing a creature type means nothing if neither cares about it.
  expect(
    ask({ favorites: ["Nobody"] }).filter(({ reasons }) => reasons.length > 0),
  ).toHaveLength(1);
});

it("only suggests commanders whose colors allow every card", () => {
  expect(names({ favorites: ["Payoff"] })).toEqual([
    "Drainer",
    "Butcher",
    "Nobody",
  ]);
  expect(names({ favorites: ["Payoff", "Raider"] })).toEqual([
    "Butcher",
    "Nobody",
  ]);
  expect(names({ favorites: ["Payoff"], colors: ["B"] })).toEqual(["Drainer"]);
  expect(names({ favorites: ["Payoff"], colors: ["R"] })).toEqual([]);
  expect(names({ colors: [] })).toEqual([]);
});

it("suggests a favorite that can lead first", () => {
  expect(ask({ favorites: ["Nobody"] })[0]).toEqual({
    oracleId: "Nobody",
    reasons: [{ kind: "favorite" }],
  });
});

it("finds commanders for a theme", () => {
  expect(ask({ theme: "typal" })[0]).toEqual({
    oracleId: "Goblin King",
    reasons: [{ kind: "theme", theme: "typal" }],
  });
  expect(names({ theme: "voltron" })[0]).toBe("Smith");
});

it("finds commanders that a collection fits, in their colors", () => {
  const collection = new Set(["Altar", "Payoff", "Raider", "Drainer"]);
  expect(ask({ collection })[0]).toEqual({
    oracleId: "Butcher",
    reasons: [
      { kind: "collection", count: 3, plans: ["sacrificing creatures"] },
    ],
  });
  expect(names({ collection, only: collection })).toEqual(["Drainer"]);
});

it("refuses a card it does not know, and keeps to the limit", () => {
  expect(() => ask({ favorites: ["Missing"] })).toThrow(RangeError);
  expect(ask({}, 2)).toHaveLength(2);
});

const partner = (name: string, colors: Color[], tags: string[]) => {
  const made = leader(name, colors, tags);
  const [face] = made.card.faces;
  return {
    ...made,
    card: { ...made.card, faces: [{ ...face, oracleText: "Partner" }] },
  } as Candidate;
};
const TEAMS = [
  ...CARDS,
  partner("Ravager", ["B"], ["sacrifice-matters"]),
  partner("Armorer", ["W"], ["synergy-equipment"]),
  partner("Bystander", ["W"], []),
  card("Oath", "Enchantment", ["W"]),
];
const teams = (request: Partial<CommanderRequest>) =>
  suggestCommanders(TEAMS, { favorites: [], ...request }, 99)
    .filter(({ partner: second }) => second)
    .map(({ oracleId, partner: second }) =>
      [oracleId, second?.oracleId].sort().join(" + "),
    );

it("suggests two commanders when each does something for the player", () => {
  const favorites = ["Payoff", "Sword"];
  expect(teams({ favorites })).toEqual(["Armorer + Ravager"]);
  const [best] = suggestCommanders(TEAMS, { favorites, colors: ["W", "B"] }, 1);
  expect([best, best?.partner]).toMatchObject([
    { reasons: [{ kind: "card" }, { kind: "colors", colors: ["B"] }] },
    { reasons: [{ kind: "card", oracleId: "Sword" }] },
  ]);
});

it("suggests a partner that only adds a color the cards need", () => {
  expect(teams({ favorites: ["Payoff", "Oath"] }).sort()).toEqual([
    "Armorer + Ravager",
    "Bystander + Ravager",
  ]);
});

it("keeps to the player's colors and cards with two commanders too", () => {
  const favorites = ["Payoff", "Sword"];
  expect(teams({ favorites, colors: ["B"] })).toEqual([]);
  expect(teams({ favorites, only: new Set(["Armorer"]) })).toEqual([]);
  expect(teams({})).toEqual([]);
});
