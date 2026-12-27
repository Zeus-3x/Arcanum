"use client";

import { type ReactNode, useRef, useState } from "react";
import { CardDetails } from "./card-details.tsx";
import { CardPeek } from "./card-peek.tsx";
import { CardSearch, type FoundCard } from "./card-search.tsx";
import { closeSheet, useCovered } from "./card-sheet.ts";
import { priceText } from "./card-text.tsx";
import { inVersion } from "./versions.tsx";

/** Cards to look through outside a deck, with details beside them. */
export function CardBrowser({
  title,
  only,
  hasCollection,
  actions = () => null,
}: {
  title: string;
  only: "commanders" | "owned";
  hasCollection: boolean;
  actions?: (card: FoundCard) => ReactNode;
}) {
  const [shown, setShown] = useState<FoundCard>();
  const opener = useRef<Element>(null);
  const covered = useCovered(shown !== undefined);
  return (
    <CardPeek>
      <div className="browser" data-details={shown !== undefined}>
        <div inert={covered}>
          <CardSearch
            title={title}
            only={only}
            identity="C"
            hasCommander={false}
            hasCollection={hasCollection}
            onShow={(card) => {
              if (!shown) opener.current = document.activeElement;
              setShown(card);
            }}
            actions={actions}
          />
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
