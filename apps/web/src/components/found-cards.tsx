import type { ReactNode } from "react";
import { accentOf } from "../accent.ts";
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
  partnerOf = () => undefined,
  colorful = false,
}: {
  cards: T[];
  onShow: (card: T) => void;
  actions: (card: T) => ReactNode;
  note?: (card: T) => ReactNode;
  /** A second card that belongs to the first, shown with it. The actions are for both. */
  partnerOf?: (card: T) => NoInfer<T> | undefined;
  /** Gives each the color of a deck that it would lead. */
  colorful?: boolean;
}) {
  const peek = usePeek();
  const show = (card: T, foot?: ReactNode) => (
    <>
      <span {...peek(card)}>
        <CardImage card={card} />
      </span>
      <div>
        <p className="title">
          <button type="button" className="open" onClick={() => onShow(card)}>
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
          {foot}
        </p>
      </div>
    </>
  );
  return (
    <ul className="finds">
      {cards.map((card) => {
        const partner = partnerOf(card);
        const accent = colorful
          ? accentOf([...card.colorIdentity, ...(partner?.colorIdentity ?? [])])
          : undefined;
        return partner ? (
          <li
            key={`${card.oracleId} ${partner.oracleId}`}
            className="duo"
            data-accent={accent}
          >
            <p className="with">Two commanders, one deck</p>
            {show(card)}
            {show(partner)}
            <p className="actions">{actions(card)}</p>
          </li>
        ) : (
          <li key={card.oracleId} data-accent={accent}>
            {show(card, <span className="actions">{actions(card)}</span>)}
          </li>
        );
      })}
    </ul>
  );
}
