import { expect, it } from "vitest";
import { tcgplayerList, tcgplayerSearch } from "./tcgplayer.ts";

it("searches for a card by name", () => {
  const url = new URL(tcgplayerSearch("Fire // Ice"));
  expect(url.origin).toBe("https://www.tcgplayer.com");
  expect(url.searchParams.get("q")).toBe("Fire // Ice");
});

it("keeps names with special characters whole", () => {
  const link = tcgplayerList([
    { shopName: "R&D's Secret Lair", quantity: 1 },
    { shopName: "Fire // Ice", quantity: 2 },
  ]);
  expect(link).toContain("c=1%20R%26D");
  expect(new URL(link ?? "").searchParams.get("c")).toBe(
    "1 R&D's Secret Lair||2 Fire // Ice",
  );
});

it("gives no link if the list is too long for one", () => {
  const cards = (count: number) =>
    Array.from({ length: count }, () => ({
      shopName: "Asmoranomardicadaistinaculdacar",
      quantity: 1,
    }));
  expect(tcgplayerList(cards(100))).not.toBeNull();
  expect(tcgplayerList(cards(500))).toBeNull();
});

it("names exact versions, unless a card has no product", () => {
  const ring = { shopName: "Ring", quantity: 1, product: 11 };
  const bolt = { shopName: "Bolt", quantity: 2 };
  expect(tcgplayerList([ring, { ...bolt, product: 22 }])).toMatch(
    /c=1-11\|\|2-22$/,
  );
  expect(tcgplayerList([ring, bolt])).toMatch(/c=1%20Ring\|\|2%20Bolt$/);
});
