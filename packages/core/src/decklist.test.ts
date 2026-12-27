import { describe, expect, it } from "vitest";
import { normalizeCardName, parseDecklist } from "./decklist.ts";

describe("parseDecklist", () => {
  it("reads sections, quantities and printings", () => {
    const { entries, unreadable } = parseDecklist(
      "\uFEFFCommander\r\n1 Krenko, Mob Boss (DDT) 52\r\n\r\nDeck:\r\n1x Sol Ring (CMM) 396 *F*\r\n35 Mountain\r\n\r\nSideboard (1)\r\n1 Fire // Ice\r\n",
    );
    expect(unreadable).toEqual([]);
    expect(entries).toEqual([
      {
        line: 2,
        section: "commander",
        quantity: 1,
        name: "Krenko, Mob Boss",
        setCode: "ddt",
        collectorNumber: "52",
      },
      {
        line: 5,
        section: "deck",
        quantity: 1,
        name: "Sol Ring",
        setCode: "cmm",
        collectorNumber: "396",
        finish: "foil",
      },
      { line: 6, section: "deck", quantity: 35, name: "Mountain" },
      { line: 9, section: "sideboard", quantity: 1, name: "Fire // Ice" },
    ]);
  });
  it("keeps unusual names whole", () => {
    const names = [
      "Borrowing 100,000 Arrows",
      "+2 Mace",
      "Hazmat Suit (Used)",
      "1996 World Champion",
    ];
    expect(
      parseDecklist(names.map((name) => `1 ${name}`).join("\n")).entries.map(
        (entry) => entry.name,
      ),
    ).toEqual(names);
  });
  it("reports lines it cannot read and skips comments", () => {
    expect(
      parseDecklist("# my deck\n// notes\nSol Ring\n1 Island"),
    ).toMatchObject({
      entries: [{ line: 4, name: "Island" }],
      unreadable: [{ line: 3, text: "Sol Ring" }],
    });
  });
});

it("normalizes names", () => {
  expect(
    normalizeCardName("  Jace, Vryn\u2019s  Prodigy/Jace, Telepath Unbound "),
  ).toBe("jace, vryn's prodigy // jace, telepath unbound");
});
