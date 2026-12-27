const SITE = "https://www.tcgplayer.com";
/** TCGplayer is reported to refuse addresses over about 8190 characters. */
const LONGEST_LINK = 8000;

/** Searches TCGplayer for one card, so the player can choose a printing. */
export const tcgplayerSearch = (shopName: string) =>
  `${SITE}/search/magic/product?${new URLSearchParams({
    productLineName: "magic",
    q: shopName,
  })}`;

/** Opens TCGplayer's Mass Entry with the cards filled in. Null if the list is too long for a link. */
export function tcgplayerList(
  cards: { shopName: string; quantity: number }[],
): string | null {
  const lines = cards.map(({ shopName, quantity }) =>
    encodeURIComponent(`${quantity} ${shopName}`),
  );
  const link = `${SITE}/massentry?productline=Magic&c=${lines.join("||")}`;
  return link.length > LONGEST_LINK ? null : link;
}
