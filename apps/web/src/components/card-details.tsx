import type { BuildReason } from "@arcanum/core";
import { type ReactNode, useEffect, useRef } from "react";
import type { VersionChoice } from "../../app/api/cards/[id]/printings/route.ts";
import type { CardView } from "../card-view.ts";
import { explainReason } from "../explain-reason.ts";
import { tcgplayerProduct, tcgplayerSearch } from "../tcgplayer.ts";
import { CardImage } from "./card-image.tsx";
import { CardText } from "./card-text.tsx";
import { Rulings } from "./rulings.tsx";
import { Versions } from "./versions.tsx";

export function CardDetails({
  card,
  price,
  reasons = [],
  children,
  onVersion,
  onResetVersion,
  onClose,
}: {
  card: CardView;
  price: string;
  /** Why the deck builder added it, if it did. */
  reasons?: BuildReason[] | undefined;
  /** What the player can do with it, right under the card. */
  children?: ReactNode;
  onVersion: (version: VersionChoice) => void;
  onResetVersion?: () => void;
  onClose: () => void;
}) {
  // Keyboard and screen reader users continue from here.
  const panel = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only another card moves the focus
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollTo(0, 0);
  }, [card.oracleId]);
  const LEGALITY: Record<string, string> = {
    legal: "Legal in Commander",
    banned: "Banned in Commander",
  };
  return (
    <aside
      ref={panel}
      className="details"
      aria-label="Card details"
      tabIndex={-1}
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <button type="button" className="close" onClick={onClose}>
        Close
      </button>
      <div className="both">
        <CardImage card={card} size="normal" />
        <div>
          <CardText card={card} />
          <p className="price">{price}</p>
          <p>
            <a
              href={
                card.chosen && card.version?.tcgplayerId
                  ? tcgplayerProduct(card.version.tcgplayerId)
                  : tcgplayerSearch(card.shopName)
              }
              target="_blank"
              rel="noreferrer"
              aria-label={`Buy on TCGplayer: ${card.name} (new tab)`}
              className="buy"
            >
              Buy on TCGplayer
            </a>
          </p>
        </div>
      </div>
      {children}
      <p className="type">
        {LEGALITY[card.commanderLegality] ?? "Not legal in Commander"}
        {card.gameChanger && " · Game Changer"}
        {card.releasesOn && ` · Not out until ${card.releasesOn}`}
      </p>
      {reasons.length > 0 && (
        <section aria-label="Why Arcanum added it">
          <h3>Why Arcanum added it</h3>
          <ul>
            {reasons.map((reason) => {
              const sentence = explainReason(reason);
              return <li key={sentence}>{sentence}</li>;
            })}
          </ul>
        </section>
      )}
      <Versions
        key={`versions ${card.oracleId}`}
        card={card}
        onChoose={onVersion}
        onReset={onResetVersion}
      />
      <Rulings key={`rulings ${card.oracleId}`} oracleId={card.oracleId} />
    </aside>
  );
}
