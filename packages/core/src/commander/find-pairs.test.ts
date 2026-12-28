import { expect, it } from "vitest";
import { canBeCommander, canPair, findPairs } from "./commanders.ts";
import type { RulesCard } from "./types.ts";

const card = (name: string, typeLine: string, oracleText = "") => ({
  card: {
    oracleId: name,
    name,
    layout: "normal",
    keywords: [],
    faces: [{ typeLine, oracleText, manaCost: "" }],
  } as unknown as RulesCard,
});
const LEGEND = "Legendary Creature — Human";
const CARDS = [
  card("Background", "Legendary Enchantment — Background"),
  card("Chooser", LEGEND, "Flying\nChoose a Background (Reminder.)"),
  card("Partner A", LEGEND, "Partner (Reminder.)"),
  card("Partner B", LEGEND, "Partner"),
  card("Survivor A", LEGEND, "Partner—Survivors"),
  card("Survivor B", LEGEND, "Partner—Survivors"),
  card("Pip", LEGEND, "Partner with Pop (Reminder.)"),
  card("Pop", LEGEND, "Partner with Pip"),
  card("Doctor", "Legendary Creature — Time Lord Doctor"),
  card("Friend", LEGEND, "Doctor's companion"),
  card("Loner", LEGEND, "Partners in crime get +1/+1."),
  card("Copy", "Creature — Human", "Partner"),
];

it("finds every pair that the rules allow, with one that can lead alone first", () => {
  const found = findPairs(CARDS);
  const expected = CARDS.flatMap((a, index) =>
    CARDS.slice(index + 1).filter((b) => canPair(a.card, b.card)),
  );
  expect(found).toHaveLength(expected.length);
  expect(found.every(([first]) => canBeCommander(first.card))).toBe(true);
  expect(
    found.map((pair) => pair.map((each) => each.card.name).join(" + ")).sort(),
  ).toEqual([
    "Chooser + Background",
    "Doctor + Friend",
    "Partner A + Partner B",
    "Pip + Pop",
    "Survivor A + Survivor B",
  ]);
});
