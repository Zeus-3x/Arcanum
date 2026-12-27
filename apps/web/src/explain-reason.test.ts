import { expect, it } from "vitest";
import {
  explainOption,
  explainReason,
  explainWeakness,
  stepName,
} from "./explain-reason.ts";

it("explains reasons in plain words", () => {
  expect(
    [
      { kind: "need", goal: "card_draw", had: 3, aim: 12 },
      { kind: "need", goal: "threat", had: 0, aim: 24 },
      { kind: "need", goal: "Death payoffs", had: 1, aim: 10 },
      {
        kind: "commander",
        tags: ["typal-goblin", "lifegain", "repeatable-lifegain", "landfall"],
      },
      { kind: "land", colors: ["R", "G"] },
    ].map((reason) => explainReason(reason as never)),
  ).toEqual([
    "Card draw: the deck had 3 and aims for about 12.",
    "Ways to win: the deck had 0 and aims for about 24.",
    "Death payoffs: the deck had 1 and aims for about 10.",
    "Shares this with your commander: goblin typal, lifegain, landfall.",
    "Makes or finds red, green mana.",
  ]);
});

it("explains weak cards in plain words", () => {
  expect(
    [
      { kind: "lacks", type: "Equipment", count: 0 },
      { kind: "lacks", type: "Wizard", count: 2 },
      { kind: "enough", goal: "ramp", count: 14, aim: 10 },
      { kind: "costly", manaValue: 7 },
    ].map((reason) => explainWeakness(reason as never)),
  ).toEqual([
    "Needs Equipment cards, and the deck has none.",
    "Needs Wizard cards, and the deck has only 2.",
    "Ramp: you have 14, and about 10 is enough.",
    "Costs 7 mana in a deck that is already expensive.",
  ]);
});

it("names the steps of a guided build, and why a card is offered", () => {
  expect(
    ["ramp", "threat", "Death payoffs", "open_slots", "lands"].map((step) =>
      stepName({ step }),
    ),
  ).toEqual([
    "Ramp",
    "Ways to win",
    "Death payoffs",
    "All nonland cards",
    "Lands",
  ]);
  const reasons = [
    { kind: "need" as const, goal: "ramp", had: 2, aim: 10 },
    { kind: "need" as const, goal: "threat", had: 4, aim: 24 },
    { kind: "owned" as const },
  ];
  expect(explainOption(reasons, "ramp")).toBe(
    "Also helps with: Ways to win. You own it.",
  );
  expect(explainOption(reasons, "open_slots")).toBe(
    "Helps with: Ramp, Ways to win. You own it.",
  );
  expect(explainOption([{ kind: "best_left" }], "ramp")).toBe(
    "A good card, though no step needs it.",
  );
});
