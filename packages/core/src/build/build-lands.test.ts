import { expect, it } from "vitest";
import type { Color, RulesCard } from "../commander/types.ts";
import { colorsExpected, dualValue, landTypesWanted } from "./build-lands.ts";

const identity: Color[] = ["W", "B", "G"];
const shares = new Map<Color, number>([
  ["W", 0.2],
  ["B", 0.3],
  ["G", 0.5],
]);
const ANY = "{T}: Add one mana of any color.";

const land = (oracleText: string): RulesCard => ({
  oracleId: "land",
  name: "Land",
  layout: "normal",
  manaValue: 0,
  colorIdentity: [],
  keywords: [],
  legalities: { commander: "legal" },
  faces: [{ typeLine: "Land", manaCost: "", oracleText }],
});
const colorsOf = (text: string) =>
  colorsExpected(land(text), identity, [], shares);
const value = (text: string) => dualValue(land(text), colorsOf(text), shares);

it.each([
  [
    "a toll as it enters",
    `This land enters tapped.\nWhen this land enters, sacrifice it unless you pay {1}.\n${ANY}`,
  ],
  [
    "a creature to tap",
    "{T}: Add {C}.\n{T}, Tap an untapped creature you control: Add one mana of any color.",
  ],
  [
    "a colored permanent",
    "{T}: Choose a color of a permanent you control. Add one mana of that color.",
  ],
  [
    "an artifact to stay",
    `At the beginning of the end step, if you control no artifacts, sacrifice this land.\n${ANY}`,
  ],
  [
    "saved counters",
    "{T}: Add {C}.\n{1}, Remove X storage counters from this land: Add X mana in any combination of {W} and/or {B}.",
  ],
])("ranks a land that needs %s below a plain tapped land", (_, text) => {
  const tapped = value("This land enters tapped.\n{T}: Add {W}, {B}, or {G}.");
  expect(value(text)).toBeLessThan(tapped ?? 0);
});

it("tells lands that often enter untapped from those that rarely do", () => {
  const often = value(
    "This land enters tapped unless you control a Plains or a Swamp.\n{T}: Add {W} or {B}.",
  );
  const rarely = value(
    "This land enters tapped unless you control a planeswalker.\n{T}: Add {W} or {B}.",
  );
  // The choice here is about scrying, not about how the land enters.
  const always = value(
    "This land enters tapped.\nWhen this land enters, you may scry 1.\n{T}: Add {W} or {B}.",
  );
  expect(often).toBeGreaterThan(rarely ?? 9);
  expect(rarely).toBe(always);
});

it("expects only the colors a land really gives", () => {
  expect(
    colorsOf(
      "This land enters tapped. As it enters, choose a color other than white.\n{T}: Add {W} or one mana of the chosen color.",
    ),
  ).toEqual(["W", "G"]);
  expect(
    value(
      "As this land enters, choose a color.\n{T}: Add one mana of the chosen color.",
    ),
  ).toBeUndefined();
  expect(
    value(
      "Reveal this card as you draft it.\n{T}: Add one mana of any color chosen as you drafted cards named Land.",
    ),
  ).toBeUndefined();
  expect(
    colorsOf(
      "{T}: Add one mana of any color that a land an opponent controls could produce.",
    ),
  ).toEqual(identity);
});

it("wants the kinds of land a commander names, even with one color", () => {
  const yuma = land(
    "Whenever a Desert card is put into your graveyard from anywhere, create a 4/2 green Plant Warrior creature token.",
  );
  expect(landTypesWanted([yuma])).toEqual(["Desert"]);
  expect(
    landTypesWanted([
      land(
        "Throw Wide the Gates — Whenever you cast a noncreature spell, you may pay X life.",
      ),
    ]),
  ).toEqual([]);
  const desert = land("This land enters tapped.\n{T}: Add {G}.");
  expect(dualValue(desert, ["G"], shares)).toBeUndefined();
  expect(dualValue(desert, ["G"], shares, true)).toBeGreaterThan(
    value("This land enters tapped.\n{T}: Add {W} or {G}.") ?? 9,
  );
});
