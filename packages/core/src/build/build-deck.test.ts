import { describe, expect, it } from "vitest";
import type { BuildLimits } from "../build-request.ts";
import type { Color, CommanderDeck, RulesCard } from "../commander/types.ts";
import { validateCommanderDeck } from "../commander/validate.ts";
import type { CardConstraint } from "../constraints.ts";
import { buildDeck } from "./build-deck.ts";
import { findWeakCards } from "./find-weak-cards.ts";
import { type GuideResult, guideBuild } from "./guide-build.ts";
import { suggestPackages } from "./suggest-packages.ts";
import { suggestSwaps } from "./suggest-swaps.ts";
import type { BuildInput, Candidate, WinningCombo } from "./workbench.ts";

const make = (
  oracleId: string,
  typeLine: string,
  {
    colors = [],
    manaCost = "{2}",
    manaValue = 2,
    oracleText = "",
    tags = [],
    sets = 1,
    power,
    releasedAt = "2010-01-01",
  }: {
    colors?: Color[];
    manaCost?: string;
    manaValue?: number;
    oracleText?: string;
    tags?: string[];
    sets?: number;
    power?: string;
    releasedAt?: string;
  } = {},
): Candidate => ({
  card: {
    oracleId,
    name: oracleId,
    layout: "normal",
    manaValue,
    colorIdentity: colors,
    keywords: [],
    legalities: { commander: "legal" },
    // Basics are new, so the rest count as old and their sets decide.
    releasedAt: typeLine.startsWith("Basic") ? "2026-01-01" : releasedAt,
    faces: [{ typeLine, manaCost, oracleText, power }],
  } satisfies RulesCard,
  tags,
  sets,
  commanderSets: 0,
});
const many = (
  count: number,
  name: string,
  type: string,
  options: Parameters<typeof make>[2],
) =>
  Array.from({ length: count }, (_, n) =>
    make(`${name} ${n}`, type, { ...options, sets: 1 + (n % 7) }),
  );

const land = (name: string, type: string, color: Color) =>
  make(name, `Basic Land — ${type}`, {
    colors: [color],
    manaCost: "",
    manaValue: 0,
  });
const BOSS = make("Boss", "Legendary Creature — Goblin", {
  colors: ["R", "G"],
  manaCost: "{R}{G}",
  power: "2",
});
const TOMB = "23467047-6dba-4498-b783-1ebc4f74b8c2";
const RED = { colors: ["R" as const], manaCost: "{1}{R}" };
const pool = [
  land("Mountain", "Mountain", "R"),
  land("Forest", "Forest", "G"),
  ...many(20, "Dual", "Land", {
    colors: ["R", "G"],
    manaCost: "",
    manaValue: 0,
    oracleText: "{T}: Add {R} or {G}.",
  }),
  ...many(30, "Beast", "Creature — Beast", {
    colors: ["G"],
    manaCost: "{2}{G}",
    manaValue: 3,
    power: "4",
  }),
  ...many(20, "Rock", "Artifact", { tags: ["mana-rock", "ramp"] }),
  ...many(20, "Study", "Sorcery", { ...RED, tags: ["pure-draw"] }),
  ...many(20, "Bolt", "Instant", { ...RED, tags: ["spot-removal"] }),
  ...many(10, "Storm", "Sorcery", { ...RED, tags: ["sweeper"] }),
  ...many(10, "Island Fan", "Artifact", { tags: ["typal-merfolk", "ramp"] }),
  make(TOMB, "Artifact", { tags: ["ramp"], sets: 50 }),
];

interface Options {
  deck?: CommanderDeck;
  constraints?: CardConstraint[];
  limits?: BuildLimits;
  usd?: Record<string, number>;
  owned?: Record<string, number> | null;
  candidates?: Candidate[];
}
function inputFor({
  deck = { commanders: ["Boss"], cards: [] },
  constraints = [],
  limits = {},
  usd = {},
  owned = null,
  candidates = pool,
}: Options = {}): BuildInput {
  const all = [BOSS, ...pool];
  return {
    deck,
    constraints,
    limits,
    cards: new Map(all.map(({ card }) => [card.oracleId, card])),
    tagsOf: new Map(all.map(({ card, tags }) => [card.oracleId, tags])),
    candidates,
    supply: {
      usd: new Map(Object.entries(usd)),
      owned: owned && new Map(Object.entries(owned)),
    },
  };
}

function build(options?: Options) {
  const input = inputFor(options);
  const result = buildDeck(input);
  if (!result.ok)
    return { codes: result.conflicts.map(({ code }) => code), ...result };
  const count = (name: string) =>
    result.deck.cards
      .filter(({ oracleId }) => oracleId.startsWith(name))
      .reduce((sum, { quantity }) => sum + quantity, 0);
  return { ...result, count, cards: input.cards };
}
function built(options?: Options) {
  const result = build(options);
  if (!result.ok) throw new Error(result.codes.join());
  return result;
}
const lock = (oracleId: string, quantity = 1): CardConstraint => ({
  oracleId,
  kind: "require",
  quantity,
});

it("fills a legal deck with a bit of everything", () => {
  const { deck, cards, count, notes } = built();
  expect(validateCommanderDeck(deck, cards).status).toBe("legal");
  expect(notes).toEqual([]);
  for (const [name, least] of [
    ["Rock", 8],
    ["Study", 8],
    ["Bolt", 7],
    ["Storm", 2],
    ["Beast", 10],
    ["Dual", 10],
    ["Mountain", 3],
    ["Forest", 3],
  ] as const)
    expect(count(name), name).toBeGreaterThanOrEqual(least);
  // These only help Merfolk.
  expect(count("Island Fan")).toBe(0);
});

describe("a two-card combo", () => {
  const strong = { ...RED, tags: ["pure-draw"], sets: 60 };
  const candidates = [
    ...pool,
    make("Combo A", "Sorcery", strong),
    make("Combo B", "Sorcery", strong),
  ];
  const twoCardCombos = [["Combo A", "Combo B"]] as const;
  const count = (limits: BuildLimits, start: string[] = []) => {
    const input = inputFor({
      candidates,
      limits,
      deck: {
        commanders: ["Boss"],
        cards: start.map((oracleId) => ({ oracleId, quantity: 1 })),
      },
    });
    for (const { card, tags } of candidates.slice(-2)) {
      (input.cards as Map<string, RulesCard>).set(card.oracleId, card);
      (input.tagsOf as Map<string, readonly string[]>).set(card.oracleId, tags);
    }
    const result = buildDeck({ ...input, twoCardCombos });
    if (!result.ok) throw new Error("No deck");
    return result.deck.cards.filter((c) => c.oracleId.startsWith("Combo"))
      .length;
  };

  it("is only built by accident in brackets that allow it", () => {
    expect(count({})).toBe(1);
    expect(count({ bracket: 2 })).toBe(1);
    expect(count({ bracket: 4 })).toBe(2);
  });

  it("stays if the player put it in", () => {
    expect(count({ bracket: 2 }, ["Combo A"])).toBe(1);
    expect(count({ bracket: 2 }, ["Combo A", "Combo B"])).toBe(2);
  });
});

describe("a deck built around a combo", () => {
  const piece = (name: string, sets = 1) =>
    make(name, "Enchantment", { ...RED, sets });
  const extra = [piece("P1"), piece("P2"), piece("P3", 40), piece("P4", 40)];
  const combo = (
    id: string,
    cards: string[],
    more: Partial<WinningCombo> = {},
  ): WinningCombo => ({
    id,
    cards,
    results: ["Infinite lifegain", "Infinite damage"],
    mana: "",
    prerequisites: "",
    ...more,
  });
  const inputWith = (
    combos: WinningCombo[],
    { start = [], ...options }: Options & { start?: string[] } = {},
  ): BuildInput => {
    const input = inputFor({
      limits: { bracket: 4 },
      candidates: [...pool, ...extra],
      ...options,
      deck: {
        commanders: ["Boss"],
        cards: start.map((oracleId) => ({ oracleId, quantity: 1 })),
      },
    });
    return {
      ...input,
      cards: new Map([
        ...input.cards,
        ...extra.map(({ card }) => [card.oracleId, card] as const),
      ]),
      combos,
    };
  };
  const pieces = (...args: Parameters<typeof inputWith>) => {
    const result = buildDeck(inputWith(...args));
    if (!result.ok) throw new Error("No deck");
    return [...result.reasons]
      .filter(([, why]) => why.some(({ kind }) => kind === "combo"))
      .map(([id]) => id)
      .sort();
  };
  const plain = combo("1", ["P1", "P2"]);

  it("has the pieces, and says what they do together", () => {
    const result = buildDeck(inputWith([plain]));
    expect(result.ok && result.reasons.get("P1")?.[0]).toEqual({
      kind: "combo",
      with: ["P2"],
      result: "Infinite damage",
    });
    expect(result.ok && result.deck.cards.map((c) => c.oracleId)).toEqual(
      expect.arrayContaining(["P1", "P2"]),
    );
  });

  it("is only made in brackets 4 and 5, unless the player wants none", () => {
    expect(pieces([plain], { limits: { bracket: 5 } })).toEqual(["P1", "P2"]);
    expect(pieces([plain], { limits: { bracket: 3 } })).toEqual([]);
    expect(pieces([plain], { limits: {} })).toEqual([]);
    expect(pieces([plain], { limits: { bracket: 4, noCombos: true } })).toEqual(
      [],
    );
  });

  it("uses a combo that wins, with good cards and few conditions", () => {
    const better = combo("2", ["P3", "P4"]);
    expect(pieces([plain, better])).toEqual(["P3", "P4"]);
    for (const worse of [
      { results: ["Infinite lifegain"] },
      { prerequisites: "You have a way to give P3 lifelink." },
      { mana: "{9}{9}" },
    ])
      expect(pieces([plain, { ...better, ...worse }])).toEqual(["P1", "P2"]);
  });

  it("prefers one with the commander, or with cards already there", () => {
    const leader = combo("2", ["P1", "Boss"]);
    expect(pieces([plain, leader])).toEqual(["P1"]);
    const other = combo("3", ["P2", "P3"]);
    expect(pieces([plain, other], { start: ["P1"] })).toEqual(["P2"]);
    expect(pieces([plain, other], { start: ["P1", "P2"] })).toEqual([]);
  });

  it("respects exclusions and the budget", () => {
    expect(
      pieces([plain], {
        constraints: [{ oracleId: "P2", kind: "exclude", quantity: 1 }],
      }),
    ).toEqual([]);
    const usd = Object.fromEntries(
      [BOSS, ...pool, ...extra].map(({ card }) => [card.oracleId, 0.1]),
    );
    const limits = { bracket: 4, budgetUsd: 100 };
    expect(pieces([plain], { limits, usd })).toEqual(["P1", "P2"]);
    expect(pieces([plain], { limits, usd: { ...usd, P2: 60 } })).toEqual([]);
  });

  it("gets a step in the guide, until the combo is there", () => {
    const step = (start: string[]) => {
      const guide = guideBuild(inputWith([plain], { start }), {
        step: "combo",
      });
      if (!guide.ok) throw new Error("No guide");
      return [
        guide.steps[0],
        guide.options.map(({ card }) => card.oracleId).sort(),
      ];
    };
    expect(step([])).toEqual([
      { step: "combo", have: 0, want: 2 },
      ["P1", "P2"],
    ]);
    expect(step(["P1"])).toEqual([{ step: "combo", have: 1, want: 2 }, ["P2"]]);
    expect(step(["P1", "P2"])).toEqual([
      { step: "combo", have: 2, want: 2 },
      [],
    ]);
  });

  it("is not advised to give up a piece", () => {
    const built = buildDeck(inputWith([plain]));
    if (!built.ok) throw new Error("No deck");
    const stars = Array.from({ length: 5 }, (_, n) =>
      make(`Star ${n}`, "Instant", {
        ...RED,
        tags: ["spot-removal"],
        sets: 60,
      }),
    );
    const weak = (combos: WinningCombo[]) =>
      findWeakCards({
        ...inputWith(combos, { candidates: [...pool, ...extra, ...stars] }),
        deck: built.deck,
      }).map(({ card }) => card.oracleId);
    expect(weak([])).toEqual(expect.arrayContaining(["P1", "P2"]));
    expect(weak([plain]).filter((id) => id.startsWith("P"))).toEqual([]);
  });
});

it("only marks down cards whose support is missing", () => {
  const best = { sets: 60, manaValue: 2 };
  const candidates = [
    ...pool,
    make("Signet", "Artifact", {
      ...best,
      tags: ["ramp", "synergy-commander"],
    }),
    make("Glitter", "Enchantment — Aura", {
      ...best,
      tags: ["synergy-enchantment"],
    }),
    make("Gardener", "Creature — Elemental", {
      ...best,
      power: "5",
      tags: ["typal-plant"],
      oracleText: "When this enters, create a 0/1 green Plant creature token.",
    }),
    make("Plant Fan", "Creature — Elf", {
      ...best,
      power: "5",
      tags: ["typal-plant"],
      oracleText: "Plants you control get +1/+1.",
    }),
  ];
  const plain = built({ candidates });
  expect(plain.count("Signet")).toBe(1);
  expect(plain.count("Gardener")).toBe(1);
  expect(plain.count("Plant Fan")).toBe(0);
  expect(plain.count("Glitter")).toBe(0);
  // Voltron asks for auras.
  const voltron = built({
    candidates,
    deck: { commanders: ["Boss"], cards: [], theme: "voltron" },
  });
  expect(voltron.count("Glitter")).toBe(1);
});

it("judges new cards by their price, since they had no time for reprints", () => {
  const fresh = { ...RED, tags: ["spot-removal"], releasedAt: "2025-06-01" };
  const { count } = built({
    candidates: [
      ...pool,
      make("Wanted", "Instant", fresh),
      make("Ignored", "Instant", fresh),
    ],
    usd: { Wanted: 4, Ignored: 0.05 },
  });
  expect(count("Wanted")).toBe(1);
  expect(count("Ignored")).toBe(0);
});

it("uses the money it is given, but not on cards that are only scarce", () => {
  const candidates = [
    ...pool,
    make("Staple", "Instant", {
      ...RED,
      tags: ["spot-removal"],
      releasedAt: "2012-05-04",
      sets: 2,
    }),
    make("Relic", "Instant", {
      ...RED,
      tags: ["spot-removal"],
      releasedAt: "1994-06-01",
      sets: 1,
    }),
  ];
  const usd = {
    ...Object.fromEntries(candidates.map(({ card }) => [card.name, 0.2])),
    Boss: 1,
    Staple: 25,
    Relic: 100,
  };
  const none = built({ candidates, usd });
  expect(none.count("Staple")).toBe(1);
  expect(none.count("Relic")).toBe(0);
  expect(
    built({ candidates, usd, limits: { budgetUsd: 500 } }).count("Staple"),
  ).toBe(1);
  expect(
    built({ candidates, usd, limits: { budgetUsd: 30 } }).count("Staple"),
  ).toBe(0);
});

it("builds faster decks for brackets 4 and 5", () => {
  const fight = { ...RED, tags: ["spot-removal"], sets: 4 };
  const mana = ["mana-rock", "ramp", "manaless-value"];
  const candidates = [
    ...pool,
    ...many(20, "Slow", "Instant", { ...fight, manaValue: 5 }),
    ...many(20, "Quick", "Instant", { ...fight, manaValue: 1 }),
    ...many(20, "Finder", "Sorcery", { ...RED, tags: ["tutor"] }),
    make("Mox", "Artifact", { manaCost: "{0}", manaValue: 0, tags: mana }),
    make("Suspended Mox", "Artifact", {
      manaCost: "",
      manaValue: 0,
      tags: [...mana, "spell-with-no-casting-cost"],
    }),
  ];
  const all = new Map(candidates.map(({ card }) => [card.oracleId, card]));
  const [normal, high, top] = [3, 4, 5].map((bracket) => {
    const { deck, count } = built({ candidates, limits: { bracket } });
    const names = deck.cards.map((card) => card.oracleId);
    const spells = names.flatMap((id) => {
      const card = all.get(id);
      return card && !card.faces[0]?.typeLine.includes("Land") ? [card] : [];
    });
    return {
      count,
      tutors: names.filter((id) => id.startsWith("Finder")).length,
      average: spells.reduce((n, c) => n + c.manaValue, 0) / spells.length,
    };
  });
  expect(high?.average).toBeLessThan(normal?.average ?? 0);
  expect(normal?.tutors).toBe(0);
  expect(high?.tutors).toBeGreaterThanOrEqual(3);
  expect(top?.tutors).toBeGreaterThan(high?.tutors ?? 0);
  expect(high?.count("Mox")).toBe(1);
  expect(high?.count("Suspended Mox")).toBe(0);
});

it("prefers cards that also fit the theme, and skips cards with no job", () => {
  const { count } = built({
    deck: { commanders: ["Boss"], cards: [], theme: "typal" },
    candidates: [
      ...pool,
      ...many(40, "Goblin", "Creature — Goblin", { ...RED, power: "1" }),
      // Printed less often than most of the Rocks.
      make("Mana Goblin", "Creature — Goblin", {
        ...RED,
        tags: ["ramp"],
        sets: 3,
        power: "1",
      }),
      make("Trinket", "Artifact", { sets: 6 }),
    ],
  });
  expect(count("Mana Goblin")).toBe(1);
  expect(count("Trinket")).toBe(0);
});

it("picks the strongest cards for a theme, but only as many as it needs", () => {
  const outlet = (name: string, tags: string[], manaValue: number) =>
    many(12, name, "Artifact", {
      tags: ["sacrifice-outlet-creature", ...tags],
      // Costly, so only the difference in kind can put them first.
      manaValue,
    });
  const { count, reasons } = built({
    deck: { commanders: ["Boss"], cards: [], theme: "aristocrats" },
    candidates: [
      ...pool,
      ...outlet("Free Outlet", ["free-sacrifice-outlet"], 3),
      ...outlet("Paid Outlet", [], 2),
    ],
  });
  expect(count("Free Outlet")).toBeGreaterThanOrEqual(6);
  expect(count("Paid Outlet")).toBeGreaterThanOrEqual(1);
  expect(
    [...reasons.values()].flat().filter((r) => r.kind === "need"),
  ).toContainEqual(expect.objectContaining({ goal: "Free sacrifice outlets" }));
});

it("gives a landfall deck something to spend its lands on", () => {
  const green = { colors: ["G" as const], manaCost: "{G}" };
  const { count } = built({
    deck: { commanders: ["Boss"], cards: [], theme: "landfall" },
    candidates: [
      ...pool,
      ...many(30, "Ramp Spell", "Sorcery", {
        ...green,
        tags: ["ramp", "land-ramp"],
      }),
      ...many(20, "Lander", "Enchantment", { ...green, tags: ["landfall"] }),
      ...many(20, "Land Counter", "Enchantment", {
        ...green,
        manaValue: 5,
        tags: ["land-count-matters"],
      }),
      ...many(20, "Giant", "Creature — Giant", {
        ...green,
        manaValue: 7,
        power: "7",
      }),
    ],
  });
  expect(count("Lander")).toBeGreaterThanOrEqual(7);
  expect(count("Land Counter")).toBeGreaterThanOrEqual(3);
  expect(count("Land Counter") + count("Giant")).toBeGreaterThanOrEqual(7);
});

it("puts the theme before a common ability of the commander", () => {
  const candidates = [
    ...pool,
    ...many(40, "Life Trinket", "Artifact", { tags: ["lifegain"] }),
    make("Rare Friend", "Artifact", { tags: ["synergy-energy"], sets: 7 }),
  ];
  const countWith = (theme?: "voltron") => {
    const input = inputFor({
      candidates,
      deck: { commanders: ["Boss"], cards: [], ...(theme && { theme }) },
    });
    const result = buildDeck({
      ...input,
      tagsOf: new Map([
        ...input.tagsOf,
        ["Boss", ["lifegain", "synergy-energy"]],
      ]),
    });
    if (!result.ok) throw new Error("not built");
    return (name: string) =>
      result.deck.cards.filter(({ oracleId }) => oracleId.startsWith(name))
        .length;
  };
  // Without a theme, what the commander does is the best clue there is.
  expect(countWith()("Life Trinket")).toBeGreaterThan(0);
  expect(countWith("voltron")("Life Trinket")).toBe(0);
  expect(countWith("voltron")("Rare Friend")).toBe(1);
});

it("wants landfall creatures that grow, and no colorless giants as payoffs", () => {
  const green = { colors: ["G" as const], manaCost: "{G}" };
  const { count } = built({
    deck: { commanders: ["Boss"], cards: [], theme: "landfall" },
    candidates: [
      ...pool,
      // Reprinted more, so they win unless growing counts for something.
      ...many(20, "Lander", "Creature — Elf", {
        ...green,
        sets: 8,
        tags: ["landfall"],
        oracleText: "Whenever a land you control enters, you gain 1 life.",
      }),
      ...many(20, "Grower", "Creature — Cat", {
        ...green,
        tags: ["landfall"],
        oracleText:
          "Landfall — Whenever a land you control enters, this creature gets +2/+2 until end of turn.",
      }),
      ...many(20, "Golem", "Artifact Creature — Golem", {
        manaCost: "{7}",
        manaValue: 7,
        power: "7",
        sets: 8,
      }),
      ...many(20, "Giant", "Creature — Giant", {
        ...green,
        manaValue: 7,
        power: "7",
      }),
    ],
  });
  expect(count("Grower")).toBeGreaterThanOrEqual(3);
  expect(count("Giant")).toBeGreaterThan(count("Golem"));
});

it("does not link cards to the commander by a tag that covers unrelated cards", () => {
  const candidates = [
    ...pool,
    make("Name Card", "Artifact", { tags: ["name-matters"] }),
    make("Grave Card", "Artifact", { tags: ["lands-in-graveyard-matter"] }),
  ];
  const input = inputFor({
    candidates,
    deck: { commanders: ["Boss"], cards: [] },
  });
  const result = buildDeck({
    ...input,
    tagsOf: new Map([
      ...input.tagsOf,
      ["Boss", ["name-matters", "lands-in-graveyard-matter"]],
    ]),
  });
  if (!result.ok) throw new Error("not built");
  const ids = result.deck.cards.map(({ oracleId }) => oracleId);
  expect(ids).toContain("Grave Card");
  expect(ids).not.toContain("Name Card");
});

it("adds Sol Ring to a deck that already has more ramp than it wants", () => {
  const ramp = many(25, "Ramp Spell", "Sorcery", { tags: ["ramp"] });
  const { count } = built({
    deck: {
      commanders: ["Boss"],
      cards: ramp.map(({ card }) => ({ oracleId: card.oracleId, quantity: 1 })),
    },
    candidates: [
      ...pool,
      ...ramp,
      make("Slow Rock", "Artifact", { tags: ["ramp", "mana-rock"] }),
      make("Fast Rock", "Artifact", {
        manaValue: 1,
        tags: ["ramp", "mana-rock", "full-refund", "adds-multiple-mana"],
      }),
    ],
  });
  expect(count("Fast Rock")).toBe(1);
  expect(count("Slow Rock")).toBe(0);
});

it("gives the same deck whatever order the cards come in", () => {
  expect(built({ candidates: [...pool].reverse() }).deck).toEqual(built().deck);
});

it("keeps the deck and locks, and leaves out exclusions", () => {
  const best = "Rock 6";
  expect(built().count(best)).toBe(1);
  const { count, deck } = built({
    deck: {
      commanders: ["Boss"],
      cards: [{ oracleId: "Island Fan 3", quantity: 1 }],
    },
    constraints: [
      lock("Mountain", 25),
      lock("Island Fan 4"),
      { oracleId: best, kind: "exclude", quantity: 1 },
    ],
  });
  // Locking a Merfolk card is a hint, so more of them may join these two.
  expect(count("Island Fan 3")).toBe(1);
  expect(count("Island Fan 4")).toBe(1);
  expect(count("Mountain")).toBeGreaterThanOrEqual(25);
  expect(count(best)).toBe(0);
  expect(deck.commanders).toEqual(["Boss"]);
});

it("gives a reason for each new card, true when it was chosen", () => {
  const { deck, reasons } = built({
    deck: {
      commanders: ["Boss"],
      cards: [{ oracleId: "Bolt 1", quantity: 1 }],
    },
    constraints: [lock("Study 1")],
  });
  expect(reasons.has("Bolt 1")).toBe(false);
  expect(reasons.get("Study 1")).toEqual([{ kind: "locked" }]);
  expect(reasons.get("Mountain")).toEqual([{ kind: "basic_land" }]);
  expect(reasons.get("Dual 6")).toEqual([{ kind: "land", colors: ["R", "G"] }]);
  for (const { oracleId } of deck.cards)
    if (oracleId !== "Bolt 1")
      expect(reasons.get(oracleId)?.length, oracleId).toBeGreaterThan(0);
  // Each removal spell saw one more than the one before, starting from the one already there.
  const had = [...reasons]
    .filter(([id]) => id.startsWith("Bolt"))
    .flatMap(([, list]) => list)
    .flatMap((why) =>
      why.kind === "need" && why.goal === "spot_removal" ? [why.had] : [],
    );
  expect(had).toEqual(had.map((_, n) => n + 1));
  expect(had.length).toBeGreaterThan(3);
});

describe("limits", () => {
  const usd = Object.fromEntries(
    [BOSS, ...pool].map(({ card }, n) => [card.oracleId, 0.5 + (n % 9)]),
  );
  const cost = (deck: CommanderDeck, owned: Record<string, number> = {}) =>
    ["Boss", ...deck.cards.map((card) => card.oracleId)]
      .filter((id) => !["Mountain", "Forest"].includes(id) && !owned[id])
      .reduce((sum, id) => sum + (usd[id] ?? Number.NaN), 0);

  it("never spends more than the budget", () => {
    for (const budgetUsd of [10, 40, 90]) {
      const { deck } = built({ limits: { budgetUsd }, usd });
      expect(cost(deck)).toBeLessThanOrEqual(budgetUsd);
    }
  });
  it("skips cards without a price if there is a budget", () => {
    const { "Rock 6": _, ...known } = usd;
    expect(
      built({ limits: { budgetUsd: 500 }, usd: known }).count("Rock 6"),
    ).toBe(0);
  });
  it("uses only owned cards, and says when they run out", () => {
    const owned = { Boss: 1, "Rock 1": 1, "Bolt 1": 1 };
    const { deck, notes } = built({ limits: { ownedOnly: true }, owned });
    expect(deck.cards.map((card) => card.oracleId).sort()).toEqual([
      "Bolt 1",
      "Forest",
      "Mountain",
      "Rock 1",
    ]);
    expect(notes).toHaveLength(1);
  });
  it("adds fast mana Game Changers only when the bracket allows it", () => {
    expect(built().count(TOMB)).toBe(0);
    expect(built({ limits: { bracket: 4 } }).count(TOMB)).toBe(1);
  });
});

describe("refuses", () => {
  it("without a commander, or without room", () => {
    expect(build({ deck: { commanders: [], cards: [] } })).toMatchObject({
      codes: ["needs_commander"],
    });
    const full = [{ oracleId: "Mountain", quantity: 99 }];
    expect(
      build({ deck: { commanders: ["Boss"], cards: full } }),
    ).toMatchObject({ codes: ["deck_full"] });
  });
  it("when a lock or a card in the deck breaks a limit", () => {
    const usd = { Boss: 1, "Rock 1": 30 };
    const limits = { budgetUsd: 20 };
    expect(build({ limits, usd, constraints: [lock("Rock 1")] })).toMatchObject(
      {
        conflicts: [{ code: "over_budget" }],
      },
    );
    // It is not locked, so it can simply be removed.
    expect(
      build({
        limits,
        usd,
        deck: {
          commanders: ["Boss"],
          cards: [{ oracleId: "Rock 1", quantity: 1 }],
        },
      }),
    ).toMatchObject({
      conflicts: [
        {
          code: "over_budget",
          resolutions: ["raise_budget", "remove_from_deck", "change_commander"],
        },
      ],
    });
  });
});

describe("suggestSwaps", () => {
  const { deck } = built();
  const swapsFor = (oracleId: string, options: Options = {}) => {
    const result = suggestSwaps(inputFor({ deck, ...options }), oracleId);
    if (!result.ok) throw new Error(result.reason);
    return result.swaps;
  };
  const inDeck = (prefix: string) => {
    const found = deck.cards.find((c) => c.oracleId.startsWith(prefix));
    if (!found) throw new Error(`No ${prefix} in the deck`);
    return found.oracleId;
  };

  it("offers new cards with the same job", () => {
    const swaps = swapsFor(inDeck("Bolt"));
    expect(swaps).toHaveLength(5);
    for (const { card, goals, causes } of swaps) {
      expect(card.name).toMatch(/^Bolt/);
      expect(deck.cards.map((c) => c.oracleId)).not.toContain(card.oracleId);
      expect(goals).toEqual([]);
      expect(causes).toEqual([]);
    }
  });
  it("offers lands for lands", () => {
    const swaps = swapsFor(inDeck("Dual"));
    expect(swaps.length).toBeGreaterThan(0);
    for (const { card, colors } of swaps) {
      expect(card.name).toMatch(/^Dual/);
      expect(colors).toEqual({ from: ["R", "G"], to: ["R", "G"] });
    }
  });
  it("counts the money the old card frees up", () => {
    const old = inDeck("Bolt");
    const limits = { budgetUsd: 10 };
    const usd = Object.fromEntries(
      [BOSS, ...pool].map(({ card }) => [card.oracleId, 0]),
    );
    const others = Object.fromEntries(
      pool
        .filter(
          ({ card }) => !deck.cards.some((c) => c.oracleId === card.oracleId),
        )
        .map(({ card }, n) => [card.oracleId, n % 2 ? 10 : 11]),
    );
    const swaps = swapsFor(old, {
      limits,
      usd: { ...usd, ...others, [old]: 10 },
    });
    expect(swaps.length).toBeGreaterThan(0);
    for (const { usd: price } of swaps) expect(price).toBe(10);
  });
  it("respects exclusions and owned cards", () => {
    const old = inDeck("Bolt");
    const [first] = swapsFor(old);
    if (!first) throw new Error("No swaps");
    const id = first.card.oracleId;
    const names = swapsFor(old, {
      constraints: [{ oracleId: id, kind: "exclude", quantity: 1 }],
    }).map(({ card }) => card.oracleId);
    expect(names).not.toContain(id);
    expect(
      swapsFor(old, { limits: { ownedOnly: true }, owned: { [id]: 1 } }),
    ).toMatchObject([{ card: { oracleId: id }, owned: true }]);
  });
  it("leaves locked cards, basic lands and other cards alone", () => {
    const old = inDeck("Bolt");
    const reason = (id: string, constraints: CardConstraint[] = []) =>
      suggestSwaps(inputFor({ deck, constraints }), id);
    expect(reason(old, [lock(old)])).toMatchObject({ reason: "locked" });
    expect(reason("Mountain")).toMatchObject({ reason: "basic_land" });
    expect(reason("Nothing")).toMatchObject({ reason: "not_in_deck" });
  });
});

describe("findWeakCards", () => {
  const { deck } = built();
  const star = make("Star", "Instant", { tags: ["spot-removal"], sets: 40 });
  /** The built deck with one card swapped for another, and one clearly better card outside it. */
  const withCard = (candidate: Candidate, options: Options = {}) => {
    const [first] = deck.cards.filter((c) => c.oracleId.startsWith("Bolt"));
    const { oracleId } = candidate.card;
    return findWeakCards(
      inputFor({
        ...options,
        candidates: [...pool, star, candidate],
        deck: {
          ...deck,
          ...options.deck,
          cards: deck.cards.map((c) =>
            c === first ? { oracleId, quantity: 1 } : c,
          ),
        },
      }),
    );
  };

  it("finds nothing to replace in a deck it built", () => {
    expect(findWeakCards(inputFor({ deck }))).toEqual([]);
  });
  it("names a card without a job, and a better one to try", () => {
    const [weak, ...rest] = withCard(make("Dud", "Artifact"));
    expect(weak).toMatchObject({
      card: { name: "Dud" },
      reasons: [{ kind: "no_job" }],
    });
    expect(weak?.better.card.name).toBe("Star");
    expect(rest).toEqual([]);
  });
  it("does not call a card weak when nothing is clearly better", () => {
    expect(
      withCard(make("Fine", "Instant", { tags: ["spot-removal"], sets: 30 })),
    ).toEqual([]);
  });
  it("keeps the first few cards that protect others", () => {
    const shield = (n: number) =>
      make(`Shield ${n}`, "Artifact", { tags: ["protection"] });
    expect(withCard(shield(0))).toEqual([]);

    const shields = [0, 1, 2, 3, 4].map(shield);
    const bolts = deck.cards.filter((c) => c.oracleId.startsWith("Bolt"));
    const weak = findWeakCards(
      inputFor({
        candidates: [...pool, star, ...shields],
        deck: {
          ...deck,
          cards: deck.cards.map((c) => {
            const oracleId = shields[bolts.indexOf(c)]?.card.oracleId;
            return oracleId ? { oracleId, quantity: 1 } : c;
          }),
        },
      }),
    );
    expect(weak[0]?.reasons).toContainEqual({
      kind: "enough",
      goal: "protection",
      count: 5,
      aim: 4,
    });
  });
  it("lists lands that only make mana, and make it badly", () => {
    const land = (oracleId: string, oracleText: string) =>
      make(oracleId, "Land", { manaCost: "", manaValue: 0, oracleText });
    const dual = deck.cards.find((c) => c.oracleId.startsWith("Dual"));
    const reasonsFor = (candidate: Candidate) =>
      findWeakCards(
        inputFor({
          candidates: [...pool, candidate],
          deck: {
            ...deck,
            cards: deck.cards.map((c) =>
              c === dual
                ? { oracleId: candidate.card.oracleId, quantity: 1 }
                : c,
            ),
          },
        }),
      ).map(({ card, reasons }) => [card.name, ...reasons.map((r) => r.kind)]);
    expect(reasonsFor(land("Dull", "{T}: Add {W}."))).toEqual([
      ["Dull", "no_colors"],
    ]);
    expect(
      reasonsFor(
        land("Slow", "This land enters tapped.\n{T}: Add {R} or {G}."),
      ),
    ).toEqual([["Slow", "tapped"]]);
    for (const useful of [
      "This land enters tapped.\nWhen this land enters, exile target player's graveyard.\n{T}: Add {B}.",
      "{T}: Add {C}.\nYou have no maximum hand size.",
      "This land enters tapped unless you control a Mountain or a Forest.\n{T}: Add {R} or {G}.",
      "{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a creature spell.",
    ])
      expect(reasonsFor(land("Useful", useful))).toEqual([]);
  });
  it("leaves locked and preferred cards alone", () => {
    for (const kind of ["require", "prefer"] as const)
      expect(
        withCard(make("Dud", "Artifact"), {
          constraints: [{ oracleId: "Dud", kind, quantity: 1 }],
        }),
      ).toEqual([]);
  });
  it("claims missing support only for types it can count", () => {
    const reasonsFor = (tag: string) =>
      withCard(make("Helper", "Artifact", { tags: [tag] })).flatMap(
        ({ reasons }) => reasons,
      );
    expect(reasonsFor("synergy-vehicle")).toContainEqual({
      kind: "lacks",
      type: "Vehicle",
      count: 0,
    });
    expect(reasonsFor("synergy-tapped").map(({ kind }) => kind)).not.toContain(
      "lacks",
    );
  });
});

describe("guideBuild", () => {
  const deckOf = (...ids: string[]): CommanderDeck => ({
    commanders: ["Boss"],
    cards: ids.map((oracleId) => ({ oracleId, quantity: 1 })),
  });
  const guide = (
    options: Options = {},
    place?: Parameters<typeof guideBuild>[1],
  ): Extract<GuideResult, { ok: true }> => {
    const result = guideBuild(inputFor(options), place);
    if (!result.ok) throw new Error(result.conflicts[0]?.message);
    return result;
  };
  const names = ({ options }: { options: { card: RulesCard }[] }) =>
    options.map(({ card }) => card.name);

  it("starts with the first thing the deck needs", () => {
    const { steps, current, options } = guide();
    expect(current).toBe("ramp");
    expect(steps.map(({ step }) => step)).toEqual([
      "ramp",
      "card_draw",
      "spot_removal",
      "sweeper",
      "threat",
      "open_slots",
      "lands",
    ]);
    expect(options).toHaveLength(5);
    expect(options[0]?.reasons[0]).toMatchObject({
      kind: "need",
      goal: "ramp",
      had: 0,
    });
  });
  it("reaches a legal deck when every step is followed", () => {
    const picks: string[] = [];
    const seen: (string | null)[] = [];
    for (;;) {
      const { current, options } = guide({ deck: deckOf(...picks) });
      if (seen.at(-1) !== current) seen.push(current);
      const [first] = options;
      if (!first) break;
      picks.push(first.card.oracleId);
    }
    expect(new Set(picks).size).toBe(picks.length);
    // Each step comes once. Only basic lands are left at the end.
    expect(seen).toEqual([...new Set(seen)]);
    expect(seen.at(-1)).toBe("lands");
    const { deck, cards, added } = built({ deck: deckOf(...picks) });
    expect(added).toBeLessThan(40);
    expect(validateCommanderDeck(deck, cards).status).toBe("legal");
  });
  it("offers more cards when asked", () => {
    const few = guideBuild(inputFor());
    const many = guideBuild(inputFor(), { most: 12 });
    if (!few.ok || !many.ok) throw new Error("No guide");
    expect(few).toMatchObject({ more: true });
    expect(many.options.slice(0, 5)).toEqual(few.options);
    expect(many.options).toHaveLength(12);
    const all = guideBuild(inputFor(), { most: 999 });
    expect(all).toMatchObject({ more: false });
  });
  it("goes past skipped steps, but still opens them by hand", () => {
    expect(guide({}, { skip: ["ramp"] }).current).toBe("card_draw");
    expect(guide({}, { skip: ["ramp"], step: "ramp" }).current).toBe("ramp");
    expect(guide({}, { step: "nonsense" }).current).toBe("ramp");
    const skip = guide().steps.map(({ step }) => step);
    expect(guide({}, { skip })).toMatchObject({ current: null, options: [] });
  });
  it("offers another card for one that was turned down", () => {
    const [first] = names(guide());
    if (!first) throw new Error("No options");
    const after = names(
      guide({
        constraints: [{ oracleId: first, kind: "exclude", quantity: 1 }],
      }),
    );
    expect(after).toHaveLength(5);
    expect(after).not.toContain(first);
  });
  it("counts locked cards that are not in the deck yet", () => {
    const place = { step: "ramp" };
    const { steps, options } = guide({ constraints: [lock("Rock 3")] }, place);
    expect(steps[0]).toMatchObject({ step: "ramp", have: 1 });
    expect(names({ options })).not.toContain("Rock 3");
  });
  it("keeps to owned cards and the budget", () => {
    expect(
      names(
        guide({
          limits: { ownedOnly: true },
          owned: { Boss: 1, "Rock 2": 1 },
        }),
      ),
    ).toEqual(["Rock 2"]);
    const usd = Object.fromEntries(
      [BOSS, ...pool].map(({ card: { name } }) => [
        name,
        name === "Rock 6" ? 90 : 0,
      ]),
    );
    expect(names(guide())).toContain("Rock 6");
    expect(names(guide({ usd, limits: { budgetUsd: 100 } }))).not.toContain(
      "Rock 6",
    );
  });
  it("explains why a deck cannot be finished", () => {
    const { deck } = built();
    expect(guideBuild(inputFor({ deck }))).toMatchObject({
      ok: false,
      conflicts: [{ code: "deck_full" }],
    });
  });
});

describe("suggestPackages", () => {
  const { deck } = built();
  const isKind = (kind: string) => (id: string) => id.startsWith(kind);
  /** The built deck with every card of one kind, up to `most`, turned into Beasts or something else. */
  const without = (kind: string, most = 99, into = "Filler") => {
    const gone = deck.cards.filter((c) => isKind(kind)(c.oracleId));
    const fillers = many(gone.length, into, "Creature — Beast", {
      colors: ["G"],
      manaCost: "{5}{G}",
      manaValue: 6,
      power: "4",
    });
    let n = 0;
    return {
      fillers,
      deck: {
        ...deck,
        cards: deck.cards.map((c) => {
          const filler = fillers[n]?.card.oracleId;
          if (!gone.includes(c) || !filler || n >= most) return c;
          n++;
          return { oracleId: filler, quantity: 1 };
        }),
      },
    };
  };
  const packagesFor = (
    { deck, fillers }: { deck: CommanderDeck; fillers: Candidate[] },
    options: Options = {},
  ) => {
    const input = inputFor({
      ...options,
      deck,
      candidates: [...pool, ...fillers],
    });
    return { input, packages: suggestPackages(input) };
  };
  const size = (cards: readonly { quantity: number }[]) =>
    cards.reduce((sum, { quantity }) => sum + quantity, 0);
  const find = (
    { packages }: ReturnType<typeof packagesFor>,
    test: (aim: (typeof packages)[number]["aim"]) => boolean,
  ) => {
    const found = packages.find(({ aim }) => test(aim));
    if (!found) throw new Error("No such package");
    return found;
  };
  const isRemoval = (aim: { kind: string; goal?: string }) =>
    aim.goal === "spot_removal";

  it("has nothing to say about a deck it built, or one that is not full", () => {
    expect(suggestPackages(inputFor({ deck }))).toEqual([]);
    expect(suggestPackages(inputFor())).toEqual([]);
  });
  it("adds several cards for what is missing, and keeps the deck legal", () => {
    const broken = without("Bolt");
    const result = packagesFor(broken);
    const { aim, cuts, adds, goals, before, after } = find(result, isRemoval);
    expect(aim).toMatchObject({ kind: "goal", from: 0, to: 5, aim: 12 });
    expect(goals).toContainEqual({
      goal: "spot_removal",
      from: 0,
      to: 5,
      aim: 12,
    });
    expect(size(cuts)).toBe(5);
    expect(size(adds)).toBe(5);
    for (const { card, reasons } of adds) {
      expect(card.name).toMatch(/^Bolt/);
      expect(reasons[0]).toMatchObject({ kind: "need", goal: "spot_removal" });
    }
    expect(after.averageManaValue).toBeLessThan(before.averageManaValue);
    expect(after.lands).toBe(before.lands);
    const next: CommanderDeck = {
      ...broken.deck,
      cards: [
        ...broken.deck.cards.filter(
          (c) => !cuts.some(({ card }) => card.oracleId === c.oracleId),
        ),
        ...adds.map(({ card, quantity }) => ({
          oracleId: card.oracleId,
          quantity,
        })),
      ],
    };
    const cards = new Map(
      [BOSS, ...pool, ...broken.fillers].map(({ card }) => [
        card.oracleId,
        card,
      ]),
    );
    expect(validateCommanderDeck(next, cards).status).toBe("legal");
  });
  it("leaves locked cards in and turned down cards out", () => {
    const broken = without("Bolt");
    const first = find(packagesFor(broken), isRemoval);
    const kept = first.cuts[0]?.card.oracleId ?? "";
    const refused = first.adds[0]?.card.oracleId ?? "";
    const again = find(
      packagesFor(broken, {
        constraints: [
          lock(kept),
          { oracleId: refused, kind: "exclude", quantity: 1 },
        ],
      }),
      isRemoval,
    );
    const ids = (list: { card: RulesCard }[]) =>
      list.map(({ card }) => card.oracleId);
    expect(ids(again.cuts)).not.toContain(kept);
    expect(ids(again.adds)).not.toContain(refused);
  });
  it("never takes a goal below what it needs to fix another", () => {
    for (const { goals } of packagesFor(without("Bolt")).packages)
      for (const { goal, from, to } of goals)
        if (to < from && goal === "ramp") expect(to).toBeGreaterThanOrEqual(8);
  });
  it("uses only owned cards if asked to", () => {
    const owned = { "Bolt 1": 1, "Bolt 2": 1, "Bolt 3": 1 };
    const { adds } = find(
      packagesFor(without("Bolt"), { limits: { ownedOnly: true }, owned }),
      isRemoval,
    );
    expect(adds.map(({ card }) => card.name).sort()).toEqual(
      Object.keys(owned),
    );
    expect(adds.every((add) => add.owned)).toBe(true);
  });
  it("adds lands when there are too few", () => {
    const { aim, cuts, adds, before, after, solves } = find(
      packagesFor(without("Dual")),
      ({ kind }) => kind === "more_lands",
    );
    expect(after.lands - before.lands).toBe(size(cuts));
    expect(aim).toMatchObject({ from: before.lands, to: after.lands });
    expect(
      adds.every(({ card }) => card.faces[0]?.typeLine.includes("Land")),
    ).toBe(true);
    expect(after.fourLands).toBeGreaterThan(before.fourLands);
    expect(solves.length + size(cuts)).toBeGreaterThan(1);
  });
  it("cuts spare basic lands when there are too many", () => {
    const beasts = deck.cards.filter((c) => isKind("Beast")(c.oracleId));
    const swapped = beasts.slice(0, 10);
    const flooded = {
      fillers: [],
      deck: {
        ...deck,
        cards: deck.cards.flatMap((c) =>
          swapped.includes(c)
            ? []
            : c.oracleId === "Mountain"
              ? [{ ...c, quantity: c.quantity + swapped.length }]
              : [c],
        ),
      },
    };
    const { cuts, adds, before, after } = find(
      packagesFor(flooded),
      ({ kind }) => kind === "fewer_lands",
    );
    expect(cuts[0]?.card.name).toBe("Mountain");
    expect(size(cuts)).toBe(size(adds));
    expect(after.lands).toBeLessThan(before.lands);
  });
  it("finds cheaper cards for a deck over its budget", () => {
    const rich = deck.cards.filter((c) => isKind("Bolt")(c.oracleId));
    const usd = Object.fromEntries([
      ...[BOSS, ...pool].map(({ card }) => [card.oracleId, 0.1]),
      ...rich.slice(0, 3).map((c) => [c.oracleId, 40]),
    ]);
    const result = packagesFor(
      { deck, fillers: [] },
      { usd, limits: { budgetUsd: 20 } },
    );
    const { cuts, adds, after } = find(result, ({ kind }) => kind === "budget");
    expect(cuts.map(({ card }) => card.oracleId).sort()).toEqual(
      rich
        .slice(0, 3)
        .map((c) => c.oracleId)
        .sort(),
    );
    for (const { card, usd: price } of adds) {
      expect(card.name).toMatch(/^Bolt/);
      expect(price).toBe(0.1);
    }
    expect(after.toBuy).toBeLessThanOrEqual(20);
  });
});
