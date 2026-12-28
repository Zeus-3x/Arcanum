"use client";

import { useState, useTransition } from "react";
import { startDeck } from "../deck-actions.ts";
import { CardBrowser } from "./card-browser.tsx";
import { CommanderFinder, type DeckWishes } from "./commander-finder.tsx";
import type { FoundCard } from "./found-cards.tsx";
import { NewDeckForm } from "./new-deck-form.tsx";

/** A commander to start with, and perhaps another to lead the deck with it. */
type Leader = FoundCard & { partner?: FoundCard };

const WAYS = {
  pick: "Pick a commander",
  help: "Help me choose",
  list: "Bring a decklist",
};

export function NewDeck({
  from,
  hasCollection,
}: {
  from: keyof typeof WAYS;
  hasCollection: boolean;
}) {
  const [way, setWay] = useState(from);
  const [wishes, setWishes] = useState<DeckWishes>({
    cards: [],
    theme: undefined,
  });
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState("");

  const begin = (card: Leader) =>
    start(async () => {
      try {
        const { cards, theme } =
          way === "help" ? wishes : { cards: [], theme: undefined };
        setProblem(
          await startDeck({
            commander: card.oracleId,
            partner: card.partner?.oracleId,
            printingId: card.chosen ? card.version?.id : undefined,
            cards: cards.map(({ oracleId }) => oracleId),
            theme,
          }),
        );
      } catch (error) {
        // Moving to the new deck also arrives here, and Next.js needs it back.
        if (
          error instanceof Error &&
          "digest" in error &&
          String(error.digest).startsWith("NEXT_REDIRECT")
        )
          throw error;
        setProblem("The deck was not created. Try again.");
      }
    });
  const actions = (card: Leader) => (
    <button
      type="button"
      className="primary"
      disabled={pending}
      aria-label={`Start deck with ${card.name}${card.partner ? ` and ${card.partner.name}` : ""}`}
      onClick={() => begin(card)}
    >
      Start deck
    </button>
  );
  return (
    <>
      <fieldset className="choice" aria-label="How to start">
        {(Object.keys(WAYS) as (keyof typeof WAYS)[]).map((each) => (
          <button
            key={each}
            type="button"
            aria-pressed={way === each}
            onClick={() => setWay(each)}
          >
            {WAYS[each]}
          </button>
        ))}
      </fieldset>
      <div className="alerts" role="alert">
        {problem}
      </div>
      {way === "list" ? (
        <NewDeckForm />
      ) : (
        <>
          <p className="note">
            {way === "help" &&
              "Your cards start in the deck, locked so nothing removes them. "}
            Next, the guide helps you choose the other cards one step at a time,
            or fills the deck for you.
          </p>
          <CardBrowser
            key={way}
            title="Commanders"
            only="commanders"
            hasCollection={hasCollection}
            actions={actions}
          >
            {way === "help"
              ? (onShow) => (
                  <CommanderFinder
                    hasCollection={hasCollection}
                    wishes={wishes}
                    onWishes={setWishes}
                    onShow={onShow}
                    actions={actions}
                  />
                )
              : undefined}
          </CardBrowser>
        </>
      )}
    </>
  );
}
