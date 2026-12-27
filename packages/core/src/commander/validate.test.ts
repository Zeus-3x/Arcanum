import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import fixture from "./fixture-cards.json" with { type: "json" };
import type { Color, CommanderDeck, RulesCard } from "./types.ts";
import { validateCommanderDeck } from "./validate.ts";

const all: RulesCard[] = fixture;
const catalog = new Map(all.map((card) => [card.oracleId, card]));

function named(name: string): RulesCard {
  const card = all.find(
    (c) => c.name === name || c.name.startsWith(`${name} // `),
  );
  if (!card) throw new Error(`${name} is not in the fixture`);
  return card;
}
const id = (name: string) => named(name).oracleId;

/** A deck filled to 100 cards with a basic land. */
function deck(
  commanders: string[],
  cards: Record<string, number> = {},
  {
    filler = "Wastes",
    size = 100,
    ...rest
  }: { filler?: string; size?: number } & Partial<CommanderDeck> = {},
): CommanderDeck {
  const used =
    commanders.length + Object.values(cards).reduce((a, b) => a + b, 0);
  return {
    commanders: commanders.map(id),
    cards: [
      ...Object.entries(cards).map(([name, quantity]) => ({
        oracleId: id(name),
        quantity,
      })),
      { oracleId: id(filler), quantity: size - used },
    ],
    ...rest,
  };
}
const check = (
  input: CommanderDeck,
  cards: ReadonlyMap<string, RulesCard> = catalog,
) => {
  const { status, issues } = validateCommanderDeck(input, cards);
  return [status, ...new Set(issues.map((issue) => issue.code))];
};

describe("deck size and copies", () => {
  it("accepts exactly 100 cards including the commander", () => {
    expect(check(deck(["Isamaru, Hound of Konda"], { "Sol Ring": 1 }))).toEqual(
      ["legal"],
    );
  });
  it.each([99, 101])("rejects %i cards", (size) => {
    expect(check(deck(["Isamaru, Hound of Konda"], {}, { size }))).toEqual([
      "illegal",
      "wrong_deck_size",
    ]);
  });
  it("allows one copy of a card, however the copies are listed", () => {
    expect(check(deck(["Isamaru, Hound of Konda"], { "Sol Ring": 2 }))).toEqual(
      ["illegal", "too_many_copies"],
    );
    const split = deck(
      ["Isamaru, Hound of Konda"],
      { "Sol Ring": 1 },
      { size: 99 },
    );
    const sneaky = {
      ...split,
      cards: [...split.cards, { oracleId: id("Sol Ring"), quantity: 1 }],
    };
    expect(check(sneaky)).toEqual(["illegal", "too_many_copies"]);
  });
  it("counts the commander as a copy", () => {
    expect(
      check(
        deck(["Isamaru, Hound of Konda"], { "Isamaru, Hound of Konda": 1 }),
      ),
    ).toEqual(["illegal", "too_many_copies"]);
  });
  it("follows cards that set their own limit", () => {
    const commander = ["Tymna the Weaver"];
    expect(
      check(deck(commander, { "Relentless Rats": 40, Nazgûl: 9 })),
    ).toEqual(["legal"]);
    expect(check(deck(commander, { Nazgûl: 10 }))).toEqual([
      "illegal",
      "too_many_copies",
    ]);
    expect(check(deck(["Krenko, Mob Boss"], { "Seven Dwarves": 8 }))).toEqual([
      "illegal",
      "too_many_copies",
    ]);
  });
  it("flags a new card with its own limit instead of guessing", () => {
    const rats = named("Relentless Rats");
    const unknown = { ...rats, oracleId: "new", name: "New Rats" };
    const input = deck(["Tymna the Weaver"], {}, { size: 98 });
    const cards = new Map(catalog).set("new", unknown);
    expect(
      check(
        { ...input, cards: [...input.cards, { oracleId: "new", quantity: 2 }] },
        cards,
      ),
    ).toEqual(["unverified", "unsupported_rule"]);
  });
  it.each([0, -1, 1.5, Number.NaN])("rejects a quantity of %s", (quantity) => {
    const input = deck(["Isamaru, Hound of Konda"]);
    expect(
      check({
        ...input,
        cards: [...input.cards, { oracleId: id("Sol Ring"), quantity }],
      }),
    ).toEqual(["illegal", "invalid_quantity"]);
  });
  it("reports cards missing from the catalog", () => {
    const input = deck(["Isamaru, Hound of Konda"], {}, { size: 99 });
    expect(
      check({
        ...input,
        cards: [...input.cards, { oracleId: "nope", quantity: 1 }],
      }),
    ).toEqual(["illegal", "unknown_card"]);
    expect(check({ ...input, commanders: ["nope"] })).toContain("unknown_card");
  });
});

describe("legality", () => {
  it("accepts meld cards but not what they meld into", () => {
    const part = { "Argoth, Sanctum of Nature": 1 };
    expect(check(deck(["Bruna, the Fading Light"]))).toEqual(["legal"]);
    expect(check(deck(["Bruna, the Fading Light"], part))).not.toContain(
      "not_legal_card",
    );
    const result = { "Brisela, Voice of Nightmares": 1 };
    expect(check(deck(["Bruna, the Fading Light"], result))).toEqual([
      "illegal",
      "not_legal_card",
    ]);
    expect(check(deck(["Brisela, Voice of Nightmares"]))).toEqual([
      "illegal",
      "ineligible_commander",
      "not_legal_card",
    ]);
  });
  it("allows a legal card before release with a warning, and explains one that is not legal yet", () => {
    const input = deck(["Isamaru, Hound of Konda"], { "Sol Ring": 1 });
    const on = (today: string, legality: string) => {
      const ring = {
        ...named("Sol Ring"),
        releasedAt: "2027-02-05",
        legalities: { commander: legality },
      };
      return validateCommanderDeck(
        input,
        new Map(catalog).set(ring.oracleId, ring),
        today,
      );
    };
    expect(on("2027-02-04", "legal")).toMatchObject({
      status: "legal",
      issues: [{ code: "not_released", severity: "warning" }],
    });
    expect(on("2027-02-05", "legal")).toMatchObject({
      status: "legal",
      issues: [],
    });
    expect(on("2027-02-04", "not_legal")).toMatchObject({
      status: "illegal",
      issues: [
        {
          code: "not_legal_card",
          message:
            "Sol Ring is not legal in Commander yet. It comes out on 2027-02-05",
        },
      ],
    });
    expect(on("2027-02-05", "not_legal").issues[0]?.message).toBe(
      "Sol Ring is not legal in Commander",
    );
  });
  it("rejects banned and never-legal cards", () => {
    expect(
      check(deck(["Isamaru, Hound of Konda"], { "Black Lotus": 1 })),
    ).toEqual(["illegal", "banned_card"]);
    const token = {
      ...named("Sol Ring"),
      oracleId: "token",
      legalities: { commander: "not_legal" },
    };
    const input = deck(["Isamaru, Hound of Konda"], {}, { size: 99 });
    const cards = new Map(catalog).set("token", token);
    expect(
      check(
        {
          ...input,
          cards: [...input.cards, { oracleId: "token", quantity: 1 }],
        },
        cards,
      ),
    ).toEqual(["illegal", "not_legal_card"]);
  });
  it("rejects a banned commander", () => {
    const banned = {
      ...named("Isamaru, Hound of Konda"),
      legalities: { commander: "banned" },
    };
    expect(
      check(
        deck(["Isamaru, Hound of Konda"]),
        new Map(catalog).set(banned.oracleId, banned),
      ),
    ).toEqual(["illegal", "banned_card"]);
  });
});

describe("choosing a commander", () => {
  it.each([
    "Isamaru, Hound of Konda",
    "Jace, Vryn's Prodigy",
    "Teferi, Temporal Archmage",
    "Grist, the Hunger Tide",
    "Ashaya's Enduring Bond",
    "Skysovereign, Consul Flagship",
    "The Seriema",
    "Thrasios, Triton Hero",
    "The Tenth Doctor",
    "Mistform Ultimus",
  ])("accepts %s", (name) => {
    expect(check(deck([name]))).toEqual(["legal"]);
  });
  it.each([
    "Jace, the Mind Sculptor",
    "Deep Space 9",
    "Grizzly Bears",
    "Sol Ring",
    "Raised by Giants",
  ])("rejects %s", (name) => {
    expect(check(deck([name]))).toEqual(["illegal", "ineligible_commander"]);
  });
  it("needs one or two commanders", () => {
    expect(check(deck([]))).toEqual(["illegal", "no_commander"]);
    expect(
      check(
        deck([
          "Thrasios, Triton Hero",
          "Tymna the Weaver",
          "Isamaru, Hound of Konda",
        ]),
      ),
    ).toEqual(["illegal", "too_many_commanders"]);
  });

  it.each([
    ["Thrasios, Triton Hero", "Tymna the Weaver"],
    ["Pir, Imaginative Rascal", "Toothy, Imaginary Friend"],
    ["Will Kenrith", "Rowan Kenrith"],
    ["Cecily, Haunted Mage", "Othelm, Sigardian Outcast"],
    ["Wilson, Refined Grizzly", "Raised by Giants"],
  ])("pairs %s with %s in either order", (a, b) => {
    expect(check(deck([a, b]))).toEqual(["legal"]);
    expect(check(deck([b, a]))).toEqual(["legal"]);
  });
  it.each([
    [
      "two cards without partner",
      "Isamaru, Hound of Konda",
      "Krenko, Mob Boss",
    ],
    [
      "partner and partner with",
      "Thrasios, Triton Hero",
      "Pir, Imaginative Rascal",
    ],
    ["different partner with pairs", "Pir, Imaginative Rascal", "Will Kenrith"],
    [
      "partner and partner—[text]",
      "Thrasios, Triton Hero",
      "Cecily, Haunted Mage",
    ],
    [
      "a Background and a card without the ability",
      "Isamaru, Hound of Konda",
      "Raised by Giants",
    ],
    [
      "a companion and a Time Lord who is not the Doctor",
      "Clara Oswald",
      "The Master, Multiplied",
    ],
  ])("does not pair %s", (_, a, b) => {
    expect(
      check(deck([a, b], {}, { chosenColors: { [id("Clara Oswald")]: "W" } })),
    ).toContain("invalid_commander_pair");
  });
  it("does not pair a card with itself", () => {
    expect(
      check(deck(["Thrasios, Triton Hero", "Thrasios, Triton Hero"])),
    ).toContain("invalid_commander_pair");
  });
});

describe("color identity", () => {
  it("combines both commanders", () => {
    const pair = ["Thrasios, Triton Hero", "Tymna the Weaver"];
    expect(validateCommanderDeck(deck(pair), catalog).colorIdentity).toEqual([
      "W",
      "U",
      "B",
      "G",
    ]);
    expect(
      check(deck(pair, { Counterspell: 1, "Swords to Plowshares": 1 })),
    ).toEqual(["legal"]);
    expect(check(deck(pair, { "Lightning Bolt": 1 }))).toEqual([
      "illegal",
      "outside_color_identity",
    ]);
  });
  it.each([
    ["hybrid mana as every color", "Tymna the Weaver", "Kitchen Finks"],
    ["both halves of a split card", "Krenko, Mob Boss", "Fire"],
    ["the back face", "Wilson, Refined Grizzly", "Arlinn, the Pack's Hope"],
    ["basic land types", "Wilson, Refined Grizzly", "Overgrown Tomb"],
    ["basic lands", "Krenko, Mob Boss", "Forest"],
  ])("counts %s", (_, commander, card) => {
    expect(check(deck([commander], { [card]: 1 }))).toEqual([
      "illegal",
      "outside_color_identity",
    ]);
  });
  it("reads basic land types even if the catalog's identity leaves them out", () => {
    const land = { ...named("Overgrown Tomb"), colorIdentity: [] };
    const cards = new Map(catalog).set(land.oracleId, land);
    expect(
      check(deck(["Krenko, Mob Boss"], { "Overgrown Tomb": 1 }), cards),
    ).toEqual(["illegal", "outside_color_identity"]);
  });
  it.each(["Clara Oswald", "The Prismatic Piper", "Faceless One"])(
    "uses the color chosen for %s",
    (name) => {
      const commanders =
        name === "Clara Oswald" ? [name, "The Tenth Doctor"] : [name];
      const choose = (color: Color) => ({
        filler: "Forest",
        chosenColors: { [id(name)]: color },
      });
      expect(check(deck(commanders, {}, choose("G")))).toEqual(["legal"]);
      expect(check(deck(commanders, {}, choose("B")))).toEqual([
        "illegal",
        "outside_color_identity",
      ]);
      expect(check(deck(commanders))).toEqual([
        "illegal",
        "missing_color_choice",
      ]);
    },
  );
  it("ignores a chosen color for any other commander", () => {
    const input = deck(
      ["Krenko, Mob Boss"],
      {},
      { filler: "Forest", chosenColors: { [id("Krenko, Mob Boss")]: "G" } },
    );
    expect(check(input)).toEqual(["illegal", "outside_color_identity"]);
  });
});

describe("Rulebreaker commanders", () => {
  it.each([
    [
      "Grizzlegom, Hurloon Hero",
      ["Overgrown Tomb", "Island"],
      ["Counterspell"],
    ],
    [
      "Maular, the Next Evolution",
      ["Elesh Norn, Grand Cenobite", "Island"],
      ["Baneslayer Angel", "Overgrown Tomb"],
    ],
    [
      "Seluma, Light of Aysen",
      ["Aurelia, the Warleader", "Mistform Ultimus", "Island"],
      ["Krenko, Mob Boss", "Overgrown Tomb"],
    ],
    [
      "The Everforger",
      ["Esper Sentinel", "Island"],
      ["Rancor", "Overgrown Tomb"],
    ],
    [
      "The Unluckiest Planeswalker",
      ["Rancor", "Island"],
      ["Counterspell", "Overgrown Tomb"],
    ],
    [
      "Valko Indorian",
      ["Elesh Norn, Grand Cenobite", "Mistform Ultimus", "Island"],
      ["Baneslayer Angel", "Overgrown Tomb"],
    ],
  ])("applies the rule for %s", (commander, allowed, refused) => {
    expect(
      check(
        deck([commander], Object.fromEntries(allowed.map((name) => [name, 1]))),
      ),
    ).toEqual(["legal"]);
    for (const name of refused) {
      expect(check(deck([commander], { [name]: 1 })), name).toEqual([
        "illegal",
        "outside_color_identity",
      ]);
    }
  });
  it("lets Tolabow's instants and sorceries share one extra color", () => {
    const check1 = (cards: Record<string, number>) =>
      check(deck(["Tolabow, Loch Rascal"], cards));
    expect(
      check1({ "Lightning Bolt": 1, Fire: 1, Counterspell: 1, Forest: 1 }),
    ).toEqual(["legal"]);
    expect(check1({ "Lightning Bolt": 1, "Swords to Plowshares": 1 })).toEqual([
      "illegal",
      "too_many_extra_colors",
    ]);
    expect(check1({ "Krenko, Mob Boss": 1 })).toEqual([
      "illegal",
      "outside_color_identity",
    ]);
  });
  it("removes only the maximum size for Whtz", () => {
    expect(check(deck(["Whtz, the Bibliophile"], {}, { size: 250 }))).toEqual([
      "legal",
    ]);
    expect(check(deck(["Whtz, the Bibliophile"], {}, { size: 99 }))).toEqual([
      "illegal",
      "wrong_deck_size",
    ]);
  });
  it("applies only when the card is the commander", () => {
    expect(
      check(
        deck(["Wilson, Refined Grizzly"], {
          "Maular, the Next Evolution": 1,
          "Elesh Norn, Grand Cenobite": 1,
        }),
      ),
    ).toEqual(["illegal", "outside_color_identity"]);
  });
  it("still enforces bans and copy limits", () => {
    expect(
      check(deck(["Seluma, Light of Aysen"], { "Aurelia, the Warleader": 2 })),
    ).toEqual(["illegal", "too_many_copies"]);
  });
  it("flags changed or unknown text instead of guessing", () => {
    const card = named("Seluma, Light of Aysen");
    const changed = {
      ...card,
      faces: card.faces.map((face) => ({
        ...face,
        oracleText: face.oracleText.replace(
          "Angel cards",
          "Angel and Demon cards",
        ),
      })),
    };
    expect(
      check(
        deck(["Seluma, Light of Aysen"]),
        new Map(catalog).set(card.oracleId, changed),
      ),
    ).toEqual(["unverified", "unsupported_rule"]);
  });
});

describe("companions", () => {
  const withCompanion = (commander: string, companion: string, cards = {}) =>
    check(deck([commander], cards, { companion: id(companion) }));
  /** The companion's issues in a deck whose commander allows every color. */
  const conditionOf = (
    companion: string,
    cards: Record<string, number>,
    options: Parameters<typeof deck>[2] = {},
    commander = "Isamaru, Hound of Konda",
  ) => {
    const anyColor = {
      ...named(commander),
      colorIdentity: ["W", "U", "B", "R", "G"],
    };
    const input = deck([commander], cards, {
      ...options,
      companion: id(companion),
    });
    const { status, issues } = validateCommanderDeck(
      input,
      new Map(catalog).set(anyColor.oracleId, anyColor),
    );
    const companionIssues = issues.filter((issue) =>
      issue.code.startsWith("companion_condition"),
    );
    return {
      status,
      severity: companionIssues.map((issue) => issue.severity),
      cards: companionIssues.flatMap((issue) =>
        issue.cards.map((card) => all.find((c) => c.oracleId === card)?.name),
      ),
    };
  };
  const legal = { status: "legal", severity: [], cards: [] };
  const broken = (...cards: string[]) => ({
    status: "illegal",
    severity: ["error"],
    cards,
  });

  it("counts the commander, and sits outside the 100 cards", () => {
    expect(conditionOf("Jegantha, the Wellspring", { "Sol Ring": 1 })).toEqual(
      legal,
    );
    // Isamaru costs one mana, which is odd.
    expect(conditionOf("Gyruda, Doom of Depths", {})).toEqual(
      broken("Isamaru, Hound of Konda"),
    );
  });
  it.each([
    [
      "Gyruda, Doom of Depths",
      "Kogla, the Titan Ape",
      ["Grizzly Bears", "Baneslayer Angel"],
      ["Baneslayer Angel"],
    ],
    [
      "Obosh, the Preypiercer",
      "Isamaru, Hound of Konda",
      ["Forest", "Sol Ring", "Fire // Ice"],
      ["Fire // Ice"],
    ],
    [
      "Keruga, the Macrosage",
      "Krenko, Mob Boss",
      ["Forest", "Baneslayer Angel", "Sol Ring"],
      ["Sol Ring"],
    ],
    [
      "Lurrus of the Dream-Den",
      "Isamaru, Hound of Konda",
      ["Forest", "Counterspell", "Baneslayer Angel"],
      ["Baneslayer Angel"],
    ],
    // Both halves of Fire // Ice cost {1}.
    [
      "Jegantha, the Wellspring",
      "Isamaru, Hound of Konda",
      ["Counterspell", "Fire // Ice", "Lightning Bolt"],
      ["Counterspell", "Fire // Ice"],
    ],
    // Mistform Ultimus is every creature type. Grist is an Insect creature outside the battlefield.
    [
      "Kaheera, the Orphanguard",
      "Ghalta, Primal Hunger",
      [
        "Mistform Ultimus",
        "Sol Ring",
        "Grist, the Hunger Tide",
        "Grizzly Bears",
      ],
      ["Grist, the Hunger Tide", "Grizzly Bears"],
    ],
    [
      "Umori, the Collector",
      "Isamaru, Hound of Konda",
      ["Forest", "Solemn Simulacrum", "Grizzly Bears", "Sol Ring"],
      ["Sol Ring"],
    ],
  ])("%s", (companion, commander, cards, failing) => {
    const input = Object.fromEntries(cards.map((name) => [name, 1]));
    expect(conditionOf(companion, input, {}, commander)).toEqual(
      broken(...failing),
    );
    const good = Object.fromEntries(
      cards.filter((name) => !failing.includes(name)).map((name) => [name, 1]),
    );
    expect(conditionOf(companion, good, {}, commander)).toEqual(legal);
  });
  it("Zirda needs an activated ability on the card itself", () => {
    const zirda = (...cards: string[]) =>
      conditionOf(
        "Zirda, the Dawnwaker",
        Object.fromEntries(cards.map((name) => [name, 1])),
        { filler: "Forest" },
        "Krenko, Mob Boss",
      );
    expect(
      zirda(
        "Overgrown Tomb",
        "Bonesplitter",
        "Samurai's Katana",
        "Hedron Archive",
        "Jace, the Mind Sculptor",
        "Skysovereign, Consul Flagship",
        "Lightning Bolt",
      ),
    ).toEqual(legal);
    // Auriok Steelshaper only makes equip cheaper. Puresteel Paladin gives equip to others, Malanthrope only names an ability after a keyword, and
    // Halvar's equip is on the back.
    const no = [
      "Grizzly Bears",
      "Puresteel Paladin",
      "Malanthrope",
      "Halvar, God of Battle",
      "Auriok Steelshaper",
    ];
    expect(zirda(...no)).toMatchObject({
      status: "illegal",
      severity: ["error"],
    });
    expect(zirda(...no).cards).toHaveLength(5);
    expect(zirda("Endrider Catalyzer")).toEqual({
      status: "unverified",
      severity: ["unverified"],
      cards: ["Endrider Catalyzer"],
    });
  });
  it("Yorion needs a commander without a maximum deck size", () => {
    const yorion = (commander: string, size: number) =>
      conditionOf("Yorion, Sky Nomad", {}, { size }, commander);
    expect(yorion("Isamaru, Hound of Konda", 100)).toMatchObject({
      status: "illegal",
      severity: ["error"],
    });
    expect(yorion("Whtz, the Bibliophile", 119)).toMatchObject({
      status: "illegal",
      severity: ["error"],
    });
    expect(yorion("Whtz, the Bibliophile", 120)).toEqual(legal);
  });
  it("asks for a check when the condition is worded differently", () => {
    const keruga = named("Keruga, the Macrosage");
    const changed = {
      ...keruga,
      colorIdentity: [],
      faces: keruga.faces.map((face) => ({
        ...face,
        oracleText: "Companion — Something new. (Reminder.)",
      })),
    };
    const input = deck(
      ["Krenko, Mob Boss"],
      {},
      { companion: keruga.oracleId },
    );
    expect(
      check(input, new Map(catalog).set(keruga.oracleId, changed)),
    ).toEqual(["unverified", "companion_condition_unchecked"]);
  });
  it("must fit the color identity", () => {
    expect(
      withCompanion("Krenko, Mob Boss", "Jegantha, the Wellspring"),
    ).toContain("outside_color_identity");
  });
  it("must have companion", () => {
    expect(withCompanion("Krenko, Mob Boss", "Sol Ring")).toEqual([
      "illegal",
      "not_a_companion",
    ]);
  });
  it("cannot be Lutri, who is still legal in a deck", () => {
    expect(
      withCompanion("Tolabow, Loch Rascal", "Lutri, the Spellchaser"),
    ).toContain("banned_companion");
    expect(check(deck(["Lutri, the Spellchaser"]))).toEqual(["legal"]);
  });
  it("cannot also be in the deck", () => {
    expect(
      withCompanion("Krenko, Mob Boss", "Jegantha, the Wellspring", {
        "Jegantha, the Wellspring": 1,
      }),
    ).toContain("companion_in_deck");
  });
});

it("never calls a deck legal when an independent check finds a basic problem", async () => {
  const entry = fc.record({
    oracleId: fc.constantFrom(...catalog.keys()),
    quantity: fc.integer({ min: 1, max: 3 }),
  });
  const ordinary = [
    "Isamaru, Hound of Konda",
    "Krenko, Mob Boss",
    "Wilson, Refined Grizzly",
    "Skysovereign, Consul Flagship",
  ];
  await fc.assert(
    fc.property(
      fc.constantFrom(...ordinary),
      fc.array(entry, { maxLength: 6 }),
      fc.integer({ min: 80, max: 99 }),
      (name, entries, wastes) => {
        const commander = named(name);
        const cards = [
          ...entries,
          { oracleId: id("Wastes"), quantity: wastes },
        ];
        const total = 1 + cards.reduce((sum, card) => sum + card.quantity, 0);
        const offColor = cards.some(({ oracleId }) =>
          catalog
            .get(oracleId)
            ?.colorIdentity.some(
              (color) => !commander.colorIdentity.includes(color),
            ),
        );
        const banned = cards.some(
          ({ oracleId }) =>
            catalog.get(oracleId)?.legalities.commander !== "legal",
        );
        const { status } = validateCommanderDeck(
          { commanders: [commander.oracleId], cards },
          catalog,
        );
        if (total !== 100 || offColor || banned) expect(status).toBe("illegal");
      },
    ),
  );
});
