const SITE = "https://www.tcgplayer.com";
/** TCGplayer is reported to refuse addresses over about 8190 characters. */
const LONGEST_LINK = 8000;

/** Searches TCGplayer for one card, so the player can choose a printing. */
export const tcgplayerSearch = (shopName: string) =>
  `${SITE}/search/magic/product?${new URLSearchParams({
    productLineName: "magic",
    q: shopName,
  })}`;

/** One exact version of a card. */
export const tcgplayerProduct = (id: number) => `${SITE}/product/${id}`;

/**
 * Opens TCGplayer's Mass Entry with the cards filled in. Null if the list is too long for a link. Product numbers
 * stand for exact versions, but numbers and names may not work in one list, so it uses numbers only if every card
 * has one.
 */
export function tcgplayerList(
  cards: {
    shopName: string;
    quantity: number;
    product?: number | undefined;
  }[],
): string | null {
  const exact = cards.every(({ product }) => product !== undefined);
  const lines = cards.map(({ shopName, quantity, product }) =>
    exact
      ? `${quantity}-${product}`
      : encodeURIComponent(`${quantity} ${shopName}`),
  );
  const link = `${SITE}/massentry?productline=Magic&c=${lines.join("||")}`;
  return link.length > LONGEST_LINK ? null : link;
}
