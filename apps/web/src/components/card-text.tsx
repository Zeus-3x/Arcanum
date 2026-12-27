import type { CardView } from "../card-view.ts";
import { Mana, RulesText } from "./mana.tsx";

/** Everything printed on the card that matters in play, one part per side. */
export function CardText({ card }: { card: CardView }) {
  return card.faces.map((face) => (
    <section key={face.name}>
      <h2>
        {face.name} <Mana cost={face.manaCost} />
      </h2>
      <p className="type">
        {face.typeLine}
        {face.stats && ` · ${face.stats}`}
      </p>
      <p className="rules">
        <RulesText text={face.oracleText} />
      </p>
    </section>
  ));
}

/** Both sides' rules together, for lists. */
export const rulesOf = (card: CardView) =>
  card.faces
    .map((face) => face.oracleText)
    .filter((text) => text !== "")
    .join("\n");

export const priceText = (usd: number | null | undefined) =>
  usd === null || usd === undefined ? "Price unknown" : `$${usd.toFixed(2)}`;
