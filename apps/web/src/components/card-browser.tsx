"use client";

import { type ReactNode, useRef, useState } from "react";
import { CardDetails } from "./card-details.tsx";
import { CardPeek } from "./card-peek.tsx";
import { CardSearch } from "./card-search.tsx";
import { closeSheet, useCovered } from "./card-sheet.ts";
import { priceText } from "./card-text.tsx";
import type { FoundCard } from "./found-cards.tsx";
import { inVersion } from "./versions.tsx";

/** Cards to look through outside a deck, with details beside them. */
export function CardBrowser({
  title,
  only,
  hasCollection,
  actions = () => null,
  children,
}: {
  title: string;
  only: "commanders" | "owned";
  hasCollection: boolean;
  actions?: (card: FoundCard) => ReactNode;
  /** Another way to find cards, instead of a search. */
  children?: ((onShow: (card: FoundCard) => void) => ReactNode) | undefined;
}) {
  const [shown, setShown] = useState<FoundCard>();
  const opener = useRef<Element>(null);
  const covered = useCovered(shown !== undefined);
  const show = (card: FoundCard) => {
    if (!shown) opener.current = document.activeElement;
    setShown(card);
  };
  return (
    <CardPeek>
      <div className="browser" data-details={shown !== undefined}>
        <div inert={covered}>
          {children?.(show) ?? (
            <CardSearch
              title={title}
              only={only}
              identity="C"
              hasCommander={false}
              hasCollection={hasCollection}
              onShow={show}
              actions={actions}
            />
          )}
        </div>
        {shown && (
          <CardDetails
            card={shown}
            price={priceText(shown.usd)}
            onVersion={(version) =>
              setShown({ ...inVersion(shown, version), usd: version.usd })
            }
            onClose={() => closeSheet(() => setShown(undefined), opener)}
          >
            <div className="actions">
              {actions(shown)}
              {shown.owned > 0 && <span>You own {shown.owned}</span>}
            </div>
          </CardDetails>
        )}
      </div>
    </CardPeek>
  );
}
