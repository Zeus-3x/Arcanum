import { expect, it } from "vitest";
import { explainReason } from "./explain-reason.ts";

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
