import type { CardView } from "../card-view.ts";
import type { DeckEdit } from "../edit-deck.ts";
import type { CombosView, ComboView } from "../find-combos.ts";
import { AdviceSection, FirstFew } from "./advice-section.tsx";
import { CardArt, CardImage } from "./card-image.tsx";
import { usePeek } from "./card-peek.tsx";
import { priceText } from "./card-text.tsx";
import { RulesText } from "./mana.tsx";

type Show = (card: CardView, usd?: number) => void;

/** The combos in the deck, how each works, and the cards that would add one. */
export function Combos({
  deckId,
  revision,
  saving,
  full,
  onShow,
  onEdit,
}: {
  deckId: string;
  revision: number;
  saving: boolean;
  /** Whether the deck has all its cards, so that one more needs a cut. */
  full: boolean;
  onShow: Show;
  onEdit: (edit: DeckEdit) => void;
}) {
  return (
    <AdviceSection<Extract<CombosView, { complete: unknown }>>
      title="Combos"
      url={`/api/decks/${deckId}/combos`}
      revision={revision}
      saving={saving}
      summary={(view) => (
        <p>
          {view.total === 0
            ? "No known combos in this deck."
            : `${view.total} known ${view.total === 1 ? "combo" : "combos"} in this deck.`}
          {view.total > view.complete.length &&
            ` These are the ${view.complete.length} simplest.`}
          {view.barredIn !== null &&
            ` Bracket ${view.barredIn} leaves out two-card combos unless your group agrees.`}
        </p>
      )}
    >
      {(view) => (
        <>
          <FirstFew items={view.complete} what="combos">
            {(complete) =>
              complete.map((combo) => (
                <details className="package" key={combo.id}>
                  <summary>
                    <h3>{combo.cards.map(({ name }) => name).join(" + ")}</h3>
                    <small>{combo.results.join(", ")}</small>
                  </summary>
                  <div className="sides">
                    <ul>
                      {combo.cards.map((card) => (
                        <ComboCard
                          key={card.oracleId}
                          card={card}
                          onShow={onShow}
                        />
                      ))}
                    </ul>
                  </div>
                  <HowItWorks combo={combo} />
                </details>
              ))
            }
          </FirstFew>
          {view.almost.length > 0 && (
            <>
              <h3>One card away</h3>
              <p className="note">
                Each of these would complete a combo with cards you already
                play.
                {full &&
                  " Your deck is full, so you also need to take a card out."}
              </p>
              <FirstFew items={view.almost} what="cards">
                {(almost) =>
                  almost.map(({ card, owned, usd, combo, others }) => (
                    <details className="package" key={card.oracleId}>
                      <summary>
                        <CardArt card={card} />
                        <h3>{card.name}</h3>
                        <small>
                          With{" "}
                          {combo.cards
                            .filter(
                              ({ oracleId }) => oracleId !== card.oracleId,
                            )
                            .map(({ name }) => name)
                            .join(" and ")}
                          : {combo.results.join(", ")}
                        </small>
                      </summary>
                      <div className="sides">
                        <ul>
                          <ComboCard card={card} usd={usd} onShow={onShow}>
                            <p className="type">
                              {owned ? "You own it." : priceText(usd)}
                              {others > 0 &&
                                ` Part of ${others} more ${others === 1 ? "combo" : "combos"} with your cards.`}
                            </p>
                            <button
                              type="button"
                              aria-disabled={saving}
                              aria-label={`Add ${card.name}`}
                              onClick={() => {
                                if (!saving)
                                  onEdit({
                                    type: "change",
                                    oracleId: card.oracleId,
                                    by: 1,
                                  });
                              }}
                            >
                              Add
                            </button>
                          </ComboCard>
                        </ul>
                      </div>
                      <HowItWorks combo={combo} />
                    </details>
                  ))
                }
              </FirstFew>
            </>
          )}
          <p className="note">
            Combos come from{" "}
            <a href="https://commanderspellbook.com">Commander Spellbook</a>.
            Their list is large, but no list has every combo.
          </p>
        </>
      )}
    </AdviceSection>
  );
}

function ComboCard({
  card,
  usd,
  onShow,
  children,
}: {
  card: CardView;
  usd?: number | null;
  onShow: Show;
  children?: React.ReactNode;
}) {
  const peek = usePeek();
  return (
    <li>
      <span {...peek(card)}>
        <CardImage card={card} />
      </span>
      <div>
        <button
          type="button"
          className="open"
          onClick={() => onShow(card, usd ?? undefined)}
        >
          {card.name}
        </button>
        {children}
      </div>
    </li>
  );
}

function HowItWorks({ combo }: { combo: ComboView }) {
  const { needs, mana, prerequisites, steps } = combo;
  const lines = (text: string) =>
    text.split("\n").filter((line) => line.trim() !== "");
  return (
    <>
      {needs.length > 0 && (
        <p>
          <b>Also needs:</b> {needs.join(", ")}
        </p>
      )}
      {mana && (
        <p>
          <b>Mana:</b> <RulesText text={mana} />
        </p>
      )}
      {lines(prerequisites).map((line) => (
        <p key={line}>
          <b>First:</b> <RulesText text={line} />
        </p>
      ))}
      <ol>
        {lines(steps).map((line) => (
          <li key={line}>
            <RulesText text={line} />
          </li>
        ))}
      </ol>
      <a href={`https://commanderspellbook.com/combo/${combo.id}/`}>
        See it on Commander Spellbook
      </a>
    </>
  );
}
