import type { CardView } from "../card-view.ts";
import { explainWeakness } from "../explain-reason.ts";
import type { WeakCardsView } from "../find-swaps.ts";
import { AdviceSection, FirstFew } from "./advice-section.tsx";
import { CardImage } from "./card-image.tsx";
import { usePeek } from "./card-peek.tsx";
import { rulesOf } from "./card-text.tsx";
import { RulesText } from "./mana.tsx";

/** The cards to replace first. It looks again after every change to the deck. */
export function WeakCards({
  deckId,
  revision,
  saving,
  hasTheme,
  cards,
  onShow,
  onSwap,
}: {
  deckId: string;
  revision: number;
  saving: boolean;
  hasTheme: boolean;
  cards: Record<string, CardView>;
  onShow: (card: CardView, usd?: number) => void;
  onSwap: (oracleId: string, next: CardView) => void;
}) {
  const peek = usePeek();
  return (
    <AdviceSection<Extract<WeakCardsView, { weak: unknown }>>
      title="Replace first"
      url={`/api/decks/${deckId}/weak-cards`}
      revision={revision}
      saving={saving}
      summary={({ weak }) => (
        <>
          {!hasTheme && (
            <p>
              <b>No theme chosen.</b> Cards that fit your plan can look weak
              here. Choose one beside the deck’s name.
            </p>
          )}
          <p className="note">
            {weak.length === 0
              ? "No card stands out as weak for this plan and your limits. Lands that do more than make mana are not judged."
              : "Weakest first, then lands, judged by your theme, commander and limits. You know your deck best, so lock any card you want to keep. Lands that do more than make mana are not judged."}
          </p>
        </>
      )}
    >
      {({ weak: found }) => (
        <FirstFew items={found} what="cards">
          {(weak) => (
            <ul className="fixes">
              {weak.map(({ oracleId, reasons, better }) => {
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
          )}
        </FirstFew>
      )}
    </AdviceSection>
  );
}
