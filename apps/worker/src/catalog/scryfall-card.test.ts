import { describe, expect, it } from "vitest";
import { rawCard, reversibleOf } from "./fixtures.ts";
import { scryfallCard, toRows } from "./scryfall-card.ts";

const rows = (raw: Record<string, unknown>) => toRows(scryfallCard.parse(raw));

describe("toRows", () => {
  it("separates the card from its printing", () => {
    const { card, printing } = rows(rawCard({ tcgplayer_id: 123 }));
    expect(printing.tcgplayerId).toBe(123);
    expect(rows(rawCard()).printing.tcgplayerId).toBeNull();
    expect(card).toMatchObject({
      name: "Test Bear",
      manaValue: 2,
      legalities: { commander: "legal" },
    });
    expect(card?.legalities).not.toHaveProperty("oldschool");
    expect(printing).toMatchObject({
      oracleId: card?.oracleId,
      setCode: "tst",
      prices: { usd: "0.10", eur: null },
    });
  });

  it("keeps both faces of a two-faced card, with colors and images from each", () => {
    const side = (name: string, color: string) => ({
      name,
      mana_cost: "",
      type_line: "Creature",
      oracle_text: `${name} text`,
      colors: [color],
      image_uris: { normal: `https://cards.scryfall.io/${name}.jpg` },
      ...(name === "Night" && { artist: "Second Artist" }),
    });
    const { card, printing } = rows(
      rawCard({
        layout: "transform",
        artist: "First Artist",
        colors: undefined,
        image_uris: undefined,
        card_faces: [side("Day", "W"), side("Night", "B")],
      }),
    );
    expect(card?.colors).toEqual(["W", "B"]);
    expect(card?.faces.map((face) => face.oracleText)).toEqual([
      "Day text",
      "Night text",
    ]);
    expect(printing.images.map(({ artist }) => artist)).toEqual([
      "First Artist",
      "Second Artist",
    ]);
  });

  it("treats a reversible card as a printing only", () => {
    const original = rawCard();
    const { card, printing } = rows(reversibleOf(original));
    expect(card).toBeUndefined();
    expect(printing.oracleId).toBe(original.oracle_id);
  });

  it.each([
    ["an unknown legality", { legalities: { commander: "maybe" } }],
    ["no Commander legality", { legalities: { modern: "legal" } }],
    ["no mana value", { cmc: undefined }],
    ["no Oracle ID", { oracle_id: undefined }],
    ["an unknown color", { color_identity: ["P"] }],
  ])("rejects a card with %s", (_, change) => {
    expect(() => rows(rawCard(change))).toThrow();
  });
});
