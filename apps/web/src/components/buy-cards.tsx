import { useState } from "react";
import { tcgplayerList } from "../tcgplayer.ts";

export interface CardToBuy {
  shopName: string;
  quantity: number;
  usd: number | undefined;
  /** TCGplayer's number for the version to buy. */
  product: number | undefined;
  /** The player picked a version that TCGplayer does not sell. */
  otherVersion: boolean;
}

/** Sends the cards the player still needs to a shop. */
export function BuyCards({
  cards,
  hasCollection,
  pricesFrom,
}: {
  cards: CardToBuy[];
  hasCollection: boolean;
  pricesFrom: string | null;
}) {
  const [copied, setCopied] = useState("");
  if (cards.length === 0) return null;
  const count = cards.reduce((sum, card) => sum + card.quantity, 0);
  const cost = cards.reduce(
    (sum, card) => sum + (card.usd ?? 0) * card.quantity,
    0,
  );
  const unpriced = cards.filter((card) => card.usd === undefined).length;
  const link = tcgplayerList(cards);
  const exact = cards.every(({ product }) => product !== undefined);
  const others = cards.filter(({ otherVersion }) => otherVersion);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        cards.map((card) => `${card.quantity} ${card.shopName}`).join("\n"),
      );
      setCopied("Copied. Paste it into any shop's list search.");
    } catch {
      setCopied("Could not copy.");
    }
  };
  return (
    <details>
      <summary>Buy {hasCollection ? "missing cards" : "this deck"}</summary>
      <p>
        {count} {count === 1 ? "card" : "cards"}, not counting basic lands.
        {cost > 0 && ` About $${cost.toFixed(2)} at the cheapest prices`}
        {cost > 0 && pricesFrom && ` on ${pricesFrom}`}
        {cost > 0 && ", without shipping."}
        {unpriced > 0 && ` Cards without a known price: ${unpriced}.`}
      </p>
      <p className="links">
        {link && (
          <a href={link} target="_blank" rel="noreferrer">
            Buy on TCGplayer (new tab)
          </a>
        )}
        <button type="button" onClick={copy}>
          Copy list to buy
        </button>
      </p>
      <p role="status">{copied}</p>
      <p className="note">
        {exact
          ? "The link asks for the versions you picked, and the cheapest version of every other card."
          : "TCGplayer does not list every card here, so the link goes by name. Check the versions there."}{" "}
        {exact &&
          others.length > 0 &&
          `It has a different version of ${others.map(({ shopName }) => shopName).join(", ")}, as TCGplayer does not sell yours. `}
        TCGplayer shows its own prices. Arcanum earns nothing from these links.
      </p>
    </details>
  );
}
