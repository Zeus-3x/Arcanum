import { describe, expect, it } from "vitest";
import { barsTwoCardCombos, sortCombos } from "./combos.ts";

const combo = (id: string, cards: string, needs: string[] = []) => ({
  id,
  cards: [...cards],
  needs,
});
const ids = (list: { id: string }[]) => list.map(({ id }) => id);
const have = new Set("abc");

it("knows which brackets leave out two-card combos", () => {
  expect([undefined, 1, 2, 3, 4, 5].map(barsTwoCardCombos)).toEqual([
    false,
    true,
    true,
    true,
    false,
    false,
  ]);
});

describe("sortCombos", () => {
  it("lists what the deck has, without larger versions of the same combo", () => {
    const { complete } = sortCombos(
      [combo("3", "abc"), combo("2", "ab"), combo("4", "c", ["Haste"])],
      have,
    );
    expect(ids(complete)).toEqual(["2", "4"]);
  });

  it("groups the rest by the one card they lack, the simplest first", () => {
    const { almost } = sortCombos(
      [
        combo("1", "abx"),
        combo("2", "cy"),
        combo("3", "acx"),
        combo("4", "axy"),
        combo("5", "az", ["Haste"]),
      ],
      have,
    );
    expect(
      almost.map(({ oracleId, combos }) => [oracleId, ids(combos)]),
    ).toEqual([
      ["y", ["2"]],
      ["x", ["1", "3"]],
    ]);
  });

  it("suggests no excluded card and nothing the deck can do already", () => {
    const { almost } = sortCombos(
      [combo("1", "ab"), combo("2", "abx"), combo("3", "ay")],
      have,
      { without: new Set("y") },
    );
    expect(almost).toEqual([]);
  });

  it("suggests no card that makes a two-card combo in a bracket without those", () => {
    const found = [combo("1", "ax"), combo("2", "bcx"), combo("3", "bcy")];
    const names = (bracket: number) =>
      sortCombos(found, have, { bracket }).almost.map((c) => c.oracleId);
    expect(names(3)).toEqual(["y"]);
    expect(names(4)).toEqual(["x", "y"]);
  });
});
