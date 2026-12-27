import { describe, expect, it } from "vitest";
import type { Color, CommanderDeck, RulesCard } from "../commander/types.ts";
import real from "./bad-deck-cards.json" with { type: "json" };
import { analyzeRoles } from "./card-roles.ts";
import { analyzeMana } from "./mana.ts";
import { findProblems } from "./problems.ts";
import type { ThemeId } from "./themes.ts";

/** Made-up colorless cards that each do one job, so only the real cards can cause a problem. */
const helper = (
  name: string,
  typeLine: string,
  tags: string[] = [],
  manaValue = 3,
) => ({
  oracleId: name,
  name,
  layout: "normal",
  manaValue,
  colorIdentity: [],
  keywords: [],
  legalities: { commander: "legal" },
  faces: [
    {
      typeLine,
      manaCost: `{${manaValue}}`,
      oracleText: "",
      ...(typeLine === "Creature" && { power: "3" }),
    },
  ],
  tags,
});
const all: (RulesCard & { tags: string[] })[] = [
  ...real,
  helper("Attacker", "Creature"),
  helper("Giant", "Creature", [], 6),
  helper("Rock", "Artifact", ["mana-rock"]),
  helper("Reader", "Artifact", ["draw-engine"]),
  helper("Cannon", "Artifact", ["spot-removal"]),
  helper("Statue", "Artifact"),
];
const byName = new Map(all.map((card) => [card.name, card]));
const cards = new Map(all.map((card) => [card.oracleId, card]));
const tagsOf = new Map(all.map((card) => [card.oracleId, card.tags]));
const id = (name: string) => {
  const card = byName.get(name);
  if (!card) throw new Error(`${name} is not in the fixture`);
  return card.oracleId;
};

/** Enough of everything, with whatever each deck leaves out changed below. */
const SOUND = { Rock: 10, Reader: 10, Cannon: 10 };

function problems(
  commander: string,
  list: Record<string, number>,
  filler: string,
  theme?: ThemeId,
) {
  const used = Object.values(list).reduce((sum, n) => sum + n, 1);
  const deck: CommanderDeck = {
    commanders: [id(commander)],
    cards: [
      ...Object.entries(list).map(([name, quantity]) => ({
        oracleId: id(name),
        quantity,
      })),
      { oracleId: id(filler), quantity: 100 - used },
    ],
    theme,
  };
  const identity = byName.get(commander)?.colorIdentity as Color[];
  const found = findProblems(deck, cards, analyzeMana(deck, cards, identity), {
    tagsOf,
    roles: analyzeRoles(deck, cards, tagsOf),
  });
  if (!found) throw new Error("The deck is not full");
  return found;
}
const codes = (...args: Parameters<typeof problems>) =>
  problems(...args).map(({ code }) => code);

describe("finds the planted flaw in a deck with", () => {
  it("18 lands and expensive cards", () => {
    expect(
      codes(
        "Omnath, Locus of Rage",
        {
          ...SOUND,
          Forest: 9,
          Mountain: 9,
          "Avenger of Zendikar": 1,
          "Craterhoof Behemoth": 1,
          "Rampaging Baloths": 1,
        },
        "Giant",
      ),
    ).toEqual([
      "too_few_lands",
      // Also true: the commander and two of these reward extra lands, and nothing plays any.
      "package_missing_part",
      "curve_too_high",
    ]);
  });

  it("lands of the wrong color", () => {
    const found = problems(
      "Talion, the Kindly Lord",
      {
        ...SOUND,
        Island: 35,
        Swamp: 2,
        "Phyrexian Arena": 1,
        "Massacre Wurm": 1,
        "Phyrexian Obliterator": 1,
      },
      "Attacker",
    );
    expect(found).toMatchObject([
      {
        code: "missing_color_sources",
        // Early plays aim higher, so this is further from its goal than the bigger black cards.
        cards: [id("Phyrexian Arena")],
      },
    ]);
    expect(found[0]?.message).toContain("Too few black lands: 2 make it");
  });

  it("death payoffs and nothing to sacrifice", () => {
    expect(
      problems(
        "Teysa Karlov",
        {
          ...SOUND,
          Plains: 18,
          Swamp: 19,
          "Blood Artist": 1,
          "Zulaport Cutthroat": 1,
          "Bastion of Remembrance": 1,
        },
        "Attacker",
      ),
    ).toMatchObject([
      {
        code: "package_missing_part",
        message:
          "3 death payoffs, but no creature sacrifice outlets to go with them.",
        cards: [
          id("Blood Artist"),
          id("Zulaport Cutthroat"),
          id("Bastion of Remembrance"),
        ],
      },
    ]);
  });

  it("no way to win and few answers", () => {
    expect(
      codes(
        "Talrand, Sky Summoner",
        { Rock: 10, Reader: 10, Island: 36, Counterspell: 1, Ponder: 1 },
        "Statue",
      ),
    ).toEqual(["too_few_threats", "too_little_interaction"]);
  });

  const meren = {
    ...SOUND,
    Forest: 18,
    Swamp: 19,
    Victimize: 1,
    "Animate Dead": 1,
  };
  it("a graveyard plan and hate that hits its own graveyard", () => {
    expect(
      problems(
        "Meren of Clan Nel Toth",
        { ...meren, "Planar Void": 1 },
        "Attacker",
      ),
    ).toMatchObject([
      // Three cards return creatures, and nothing here fills the graveyard.
      { code: "package_missing_part" },
      { code: "cards_work_against_plan", cards: [id("Planar Void")] },
    ]);
  });

  it("but not hate that only hits opponents", () => {
    expect(
      codes(
        "Meren of Clan Nel Toth",
        { ...meren, "Leyline of the Void": 1 },
        "Attacker",
      ),
    ).not.toContain("cards_work_against_plan");
  });
});

it("stays quiet about a sound deck and an unfinished one", () => {
  const sound = { ...SOUND, Forest: 19, Mountain: 18 };
  expect(codes("Omnath, Locus of Rage", sound, "Attacker")).toEqual([]);
  const deck = { commanders: [id("Omnath, Locus of Rage")], cards: [] };
  expect(findProblems(deck, cards, analyzeMana(deck, cards, []))).toBeNull();
});

it("compares a chosen theme with what the deck has", () => {
  expect(
    codes(
      "Omnath, Locus of Rage",
      { ...SOUND, Forest: 19, Mountain: 18 },
      "Attacker",
      "voltron",
    ),
  ).toEqual([
    "package_missing_part",
    "package_missing_part",
    "commander_unprotected",
  ]);
});

it("does not judge X spells as if X were zero", () => {
  const deck: CommanderDeck = {
    commanders: [id("Talrand, Sky Summoner")],
    cards: [
      { oracleId: id("Blue Sun's Zenith"), quantity: 1 },
      { oracleId: id("Island"), quantity: 98 },
    ],
  };
  // The commander costs {2}{U}{U}; the Zenith is {X}{U}{U}{U}.
  expect(analyzeMana(deck, cards, ["U"]).colors[0]?.hardest?.turn).not.toBe(3);
});

it("points out two-card combos only in brackets that leave them out", () => {
  const cards = new Map(
    ["Boss", "A", "B"].map((name) => [
      name,
      { ...(byName.get("Forest") as RulesCard), oracleId: name, name },
    ]),
  );
  const deck: CommanderDeck = {
    commanders: ["Boss"],
    cards: [
      { oracleId: "A", quantity: 98 },
      { oracleId: "B", quantity: 1 },
    ],
  };
  const found = (bracket?: number) =>
    findProblems(deck, cards, analyzeMana(deck, cards, []), undefined, {
      pairs: [
        ["B", "Boss"],
        ["A", "missing"],
      ],
      bracket,
    })?.map(({ code, cards }) => [code, cards]);
  expect(found(3)).toEqual([["two_card_combo", ["B", "Boss"]]]);
  expect(found(4)).toEqual([]);
  expect(found()).toEqual([]);
});
