import { expect, it } from "vitest";
import { withCommanders, withCompanion, withCopies } from "./edit-deck.ts";

const deck = {
  commanders: ["a"],
  cards: [{ oracleId: "b", quantity: 2 }],
  chosenColors: { a: "W" as const },
};

it("adds, changes and removes copies", () => {
  expect(withCopies(deck, "c", (n) => n + 1).cards).toContainEqual({
    oracleId: "c",
    quantity: 1,
  });
  expect(withCopies(deck, "b", (n) => n - 1).cards).toEqual([
    { oracleId: "b", quantity: 1 },
  ]);
  expect(withCopies(deck, "b", (n) => n - 5).cards).toEqual([]);
});
it("moves a card from the deck to commander and forgets old color choices", () => {
  expect(withCommanders(deck, ["b"])).toEqual({
    commanders: ["b"],
    cards: [],
    chosenColors: {},
  });
  expect(withCommanders(deck, ["a", "b"]).chosenColors).toEqual({ a: "W" });
});
it("moves a companion out of the deck", () => {
  expect(withCompanion(deck, "b")).toMatchObject({
    companion: "b",
    cards: [{ oracleId: "b", quantity: 1 }],
  });
  expect(
    withCompanion({ ...deck, companion: "b" }, undefined).companion,
  ).toBeUndefined();
});
