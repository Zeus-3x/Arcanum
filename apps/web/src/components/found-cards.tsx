import type { ReactNode } from "react";
import type { CardView } from "../card-view.ts";
import { CardImage } from "./card-image.tsx";
import { usePeek } from "./card-peek.tsx";
import { priceText, rulesOf } from "./card-text.tsx";
import { Mana, RulesText } from "./mana.tsx";

export type FoundCard = CardView & { owned: number; usd: number | null };

/** Cards that were found, with a picture and what they do. */
export function FoundCards<T extends FoundCard>({
  cards,
  onShow,
  actions,
  note = () => null,
}: {
  cards: T[];
  onShow: (card: T) => void;
  actions: (card: T) => ReactNode;
  note?: (card: T) => ReactNode;
}) {
  const peek = usePeek();
  return (
    <ul className="finds">
      {cards.map((card) => (
        <li key={card.oracleId}>
          <span {...peek(card)}>
            <CardImage card={card} />
          </span>
          <div>
            <p className="title">
              <button
                type="button"
                className="open"
                onClick={() => onShow(card)}
              >
                {card.name}
              </button>
              <Mana cost={card.faces[0]?.manaCost ?? ""} />
            </p>
            <p className="type">{card.typeLine}</p>
            <p className="rules short-rules">
              <RulesText text={rulesOf(card)} />
            </p>
            {note(card)}
            <p className="foot">
              <small>
                {priceText(card.usd)}
                {card.releasesOn && ` · Not out until ${card.releasesOn}`}
                {card.owned > 0 && ` · You own ${card.owned}`}
              </small>
              <span className="actions">{actions(card)}</span>
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
