import { useEffect, useState } from "react";
import type { CardView } from "../card-view.ts";
import { explainWeakness } from "../explain-reason.ts";
import type { WeakCardsView } from "../find-swaps.ts";
import { CardImage } from "./card-image.tsx";
import { usePeek } from "./card-peek.tsx";
import { rulesOf } from "./card-text.tsx";
import { RulesText } from "./mana.tsx";

/** The cards to replace first. Once opened, it looks again after every change to the deck. */
export function WeakCards({
  deckId,
  revision,
  hasTheme,
  cards,
  onShow,
  onSwap,
}: {
  deckId: string;
  revision: number;
  hasTheme: boolean;
  cards: Record<string, CardView>;
  onShow: (card: CardView, usd?: number) => void;
  onSwap: (oracleId: string, next: CardView) => void;
}) {
  const peek = usePeek();
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<WeakCardsView & { revision: number }>();
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(`/api/decks/${deckId}/weak-cards`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Status ${response.status}`);
        setFound({ ...(await response.json()), revision });
      } catch {
        if (!controller.signal.aborted)
          setFound({
            message: "Could not check the cards. Close this and try again.",
            revision,
          });
      }
    })();
    return () => controller.abort();
  }, [open, deckId, revision]);

  // Old advice must not be used on a changed deck.
  const current = found?.revision === revision ? found : undefined;
  return (
    <section className="problems" aria-label="Replace first">
      <h2>Replace first</h2>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setFound(undefined);
        }}
      >
        {open ? "Hide the weakest cards" : "Find the weakest cards"}
      </button>
      <div role="status">
        {open && !current && <p className="note">Looking…</p>}
        {current && "message" in current && <p>{current.message}</p>}
        {current && "weak" in current && (
          <>
            {!hasTheme && (
              <p>
                <b>No theme chosen.</b> Cards that fit your plan can look weak
                here. Choose one beside the deck’s name.
              </p>
            )}
            <p className="note">
              {current.weak.length === 0
                ? "No card stands out as weak for this plan and your limits. Lands that do more than make mana are not judged."
                : "Weakest first, then lands, judged by your theme, commander and limits. You know your deck best, so lock any card you want to keep. Lands that do more than make mana are not judged."}
            </p>
            <ul className="fixes">
              {current.weak.map(({ oracleId, reasons, better }) => {
                const card = cards[oracleId];
                return (
                  card && (
                    <li key={oracleId}>
                      <div className="pair">
                        {[card, better.card].map((each) => (
                          <div key={each.oracleId} {...peek(each)}>
                            <CardImage card={each} />
                            <button
                              type="button"
                              className="open"
                              onClick={() =>
                                each === card
                                  ? onShow(each)
                                  : onShow(each, better.usd ?? undefined)
                              }
                            >
                              {each.name}
                            </button>
                          </div>
                        ))}
                      </div>
                      <p>{reasons.map(explainWeakness).join(" ")}</p>
                      <p>
                        <b>Try {better.card.name}</b>{" "}
                        {better.owned
                          ? "(you own it)"
                          : better.usd === null
                            ? "(price unknown)"
                            : `(about $${better.usd.toFixed(2)})`}
                      </p>
                      <p className="rules short-rules">
                        <RulesText text={rulesOf(better.card)} />
                      </p>
                      <button
                        type="button"
                        className="primary"
                        aria-label={`Swap ${card.name} for ${better.card.name}`}
                        onClick={() => onSwap(oracleId, better.card)}
                      >
                        Swap
                      </button>
                    </li>
                  )
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
