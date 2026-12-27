import { useEffect, useState } from "react";
import type { CardView } from "../card-view.ts";
import { explainWeakness } from "../explain-reason.ts";
import type { WeakCardsView } from "../find-swaps.ts";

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
  onShow: (card: CardView) => void;
  onSwap: (oracleId: string, next: CardView) => void;
}) {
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
                here. Choose one under “What your cards do”.
              </p>
            )}
            <p className="note">
              {current.weak.length === 0
                ? "No card stands out as weak for this plan and your limits. Lands that do more than make mana are not judged."
                : "Weakest first, then lands, judged by your theme, commander and limits. You know your deck best, so lock any card you want to keep. Lands that do more than make mana are not judged."}
            </p>
            <ul>
              {current.weak.map(({ oracleId, reasons, better }) => {
                const card = cards[oracleId];
                return (
                  card && (
                    <li key={oracleId}>
                      <button type="button" onClick={() => onShow(card)}>
                        {card.name}
                      </button>{" "}
                      {reasons.map(explainWeakness).join(" ")}{" "}
                      <span className="try">
                        Try{" "}
                        <button
                          type="button"
                          onClick={() => onShow(better.card)}
                        >
                          {better.card.name}
                        </button>{" "}
                        {better.owned
                          ? "(you own it)"
                          : better.usd === null
                            ? "(price unknown)"
                            : `(about $${better.usd.toFixed(2)})`}{" "}
                        <button
                          type="button"
                          aria-label={`Swap ${card.name} for ${better.card.name}`}
                          onClick={() => onSwap(oracleId, better.card)}
                        >
                          Swap
                        </button>
                      </span>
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
