import { describe, expect, it } from "vitest";
import { type BuildLimits, checkBuildRequest } from "./build-request.ts";
import fixture from "./commander/fixture-cards.json" with { type: "json" };
import type { RulesCard } from "./commander/types.ts";
import type { CardConstraint } from "./constraints.ts";

const real: RulesCard[] = fixture;
const id = (name: string) => {
  const card = real.find((c) => c.name === name);
  if (!card) throw new Error(`${name} is not in the fixture`);
  return card.oracleId;
};
/** Real Game Changers, by their real IDs. Only the ID matters here. */
const TOMB = "23467047-6dba-4498-b783-1ebc4f74b8c2";
const NAUSEAM = "981b0e21-e5e6-4a1e-bfde-679d56623f7f";
const SHARDS = "8d03d050-391c-4311-8c42-4ee632d40fdc";
const YORION = "e15504a7-2b67-4185-b916-172145f10b19";
const colorless = real.find((c) => c.name === "Sol Ring") as RulesCard;
const cards = new Map(
  [
    ...real,
    ...[TOMB, NAUSEAM, SHARDS].map((oracleId, n) => ({
      ...colorless,
      oracleId,
      name: `Changer ${n}`,
    })),
    {
      ...colorless,
      oracleId: YORION,
      name: "Yorion, Sky Nomad",
      keywords: ["Companion"],
      faces: colorless.faces.map((face) => ({
        ...face,
        oracleText:
          "Companion — Your starting deck contains at least twenty cards more than the minimum deck size. (Reminder.)",
      })),
    },
  ].map((c) => [c.oracleId, c]),
);

const KRENKO = id("Krenko, Mob Boss");
const lock = (oracleId: string, quantity = 1): CardConstraint => ({
  oracleId,
  kind: "require",
  quantity,
});
function check({
  commanders = [KRENKO],
  companion,
  locks = [],
  limits = {},
  usd = {},
  owned = null,
}: {
  commanders?: string[];
  companion?: string;
  locks?: CardConstraint[];
  limits?: BuildLimits;
  usd?: Record<string, number>;
  owned?: Record<string, number> | null;
}) {
  const { status, conflicts } = checkBuildRequest(
    { commanders, companion },
    locks,
    limits,
    cards,
    {
      usd: new Map(Object.entries(usd)),
      owned: owned && new Map(Object.entries(owned)),
    },
  );
  return { status, codes: conflicts.map(({ code }) => code), conflicts };
}
const RING = id("Sol Ring");
const MOUNTAIN = id("Mountain");

it("accepts what fits, and asks for a commander", () => {
  expect(check({ locks: [lock(RING)] }).status).toBe("ready");
  expect(check({ commanders: [], locks: [lock(RING)] }).status).toBe(
    "needs_commander",
  );
});

it("keeps every rules conflict", () => {
  expect(check({ locks: [lock(id("Counterspell"))] })).toMatchObject({
    status: "impossible",
    codes: ["outside_color_identity"],
  });
  const { conflicts } = check({
    commanders: [id("Isamaru, Hound of Konda")],
    companion: id("Gyruda, Doom of Depths"),
  });
  const ways = new Map(conflicts.map((c) => [c.code, c.resolutions]));
  expect(ways.get("companion_condition")).toEqual(["change_companion"]);
  // A companion is not a lock, so "unlock it" would be no help.
  expect(ways.get("outside_color_identity")).toEqual([
    "change_companion",
    "change_commander",
  ]);
});

it("lets a companion wait for a bigger deck only if the deck may grow", () => {
  const whtz = id("Whtz, the Bibliophile");
  expect(check({ commanders: [whtz], companion: YORION }).status).toBe("ready");
  expect(check({ companion: YORION })).toMatchObject({
    codes: ["companion_condition"],
    conflicts: [{ resolutions: ["change_companion"] }],
  });
});

it("reports a card that must be in and out", () => {
  const out = { kind: "exclude" as const, quantity: 1 };
  expect(
    check({ locks: [lock(RING), { oracleId: RING, ...out }] }).codes,
  ).toEqual(["locked_and_excluded"]);
  expect(check({ locks: [{ oracleId: KRENKO, ...out }] }).codes).toEqual([
    "locked_and_excluded",
  ]);
  expect(check({ locks: [{ oracleId: RING, ...out }] }).status).toBe("ready");
});

describe("owned cards only", () => {
  const limits = { ownedOnly: true };
  it("needs a collection", () => {
    expect(check({ limits }).codes).toEqual(["no_collection"]);
  });
  it("counts copies, and always allows basic lands", () => {
    const owned = { [KRENKO]: 1, [RING]: 1 };
    const locks = [lock(RING), lock(MOUNTAIN, 30)];
    expect(check({ limits, owned, locks }).status).toBe("ready");
    expect(check({ limits, owned: { [RING]: 1 }, locks })).toMatchObject({
      codes: ["not_owned"],
      conflicts: [{ cards: [KRENKO] }],
    });
  });
});

describe("budget", () => {
  const usd = { [KRENKO]: 4.1, [RING]: 1.2 };
  const locks = [lock(RING)];
  it("covers the commander and locks, to the cent", () => {
    expect(check({ limits: { budgetUsd: 5.3 }, usd, locks }).status).toBe(
      "ready",
    );
    const over = check({ limits: { budgetUsd: 5.29 }, usd, locks });
    expect(over.codes).toEqual(["over_budget"]);
    expect(over.conflicts[0]?.message).toBe(
      "The cards this deck must contain cost about $5.30 to buy, over your budget of $5.29. The most expensive is Krenko, Mob Boss",
    );
  });
  it("does not charge for owned cards", () => {
    expect(
      check({ limits: { budgetUsd: 2 }, usd, locks, owned: { [KRENKO]: 1 } })
        .status,
    ).toBe("ready");
  });
  it("never treats an unknown price as free", () => {
    expect(
      check({ limits: { budgetUsd: 100 }, usd: { [RING]: 1 }, locks }).codes,
    ).toEqual(["price_unknown"]);
  });
  it("only offers to unlock cards that are locked", () => {
    const ways = (locked: CardConstraint[]) =>
      check({ limits: { budgetUsd: 0 }, usd, locks: locked }).conflicts[0]
        ?.resolutions;
    expect(ways([])).toEqual(["raise_budget", "change_commander"]);
    expect(ways(locks)).toEqual([
      "raise_budget",
      "remove_constraint",
      "change_commander",
    ]);
  });
  it("can be zero", () => {
    expect(check({ limits: { budgetUsd: 0 }, usd }).codes).toEqual([
      "over_budget",
    ]);
  });
});

describe("bracket", () => {
  const codes = (bracket: number, ...changers: string[]) =>
    check({ limits: { bracket }, locks: changers.map((c) => lock(c)) }).codes;
  it("limits Game Changers, and fast mana more strictly", () => {
    expect(codes(2, NAUSEAM)).toEqual(["bracket_limit"]);
    expect(codes(3, NAUSEAM, SHARDS)).toEqual([]);
    expect(codes(3, TOMB)).toEqual(["bracket_limit"]);
    expect(codes(4, TOMB)).toEqual([]);
    expect(codes(5, TOMB, NAUSEAM, SHARDS)).toEqual([]);
    // Two limits are broken, but one message is enough.
    expect(codes(1, TOMB)).toEqual(["bracket_limit"]);
  });
});
