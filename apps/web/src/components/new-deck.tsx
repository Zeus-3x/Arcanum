"use client";

import { useState, useTransition } from "react";
import { startDeck } from "../deck-actions.ts";
import { CardBrowser } from "./card-browser.tsx";
import { NewDeckForm } from "./new-deck-form.tsx";

export function NewDeck({
  fromList,
  hasCollection,
}: {
  fromList: boolean;
  hasCollection: boolean;
}) {
  const [list, setList] = useState(fromList);
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState("");
  return (
    <>
      <fieldset className="choice" aria-label="How to start">
        <button
          type="button"
          aria-pressed={!list}
          onClick={() => setList(false)}
        >
          Pick a commander
        </button>
        <button type="button" aria-pressed={list} onClick={() => setList(true)}>
          Bring a decklist
        </button>
      </fieldset>
      <div className="alerts" role="alert">
        {problem}
      </div>
      {list ? (
        <NewDeckForm />
      ) : (
        <>
          <p className="note">
            Next, the guide helps you choose the other 99 cards one step at a
            time, or fills the deck for you.
          </p>
          <CardBrowser
            title="Commanders"
            only="commanders"
            hasCollection={hasCollection}
            actions={(card) => (
              <button
                type="button"
                className="primary"
                disabled={pending}
                aria-label={`Start a deck with ${card.name}`}
                onClick={() =>
                  start(async () => {
                    try {
                      setProblem(
                        await startDeck(
                          card.oracleId,
                          card.chosen ? card.version?.id : undefined,
                        ),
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
                  })
                }
              >
                Start deck
              </button>
            )}
          />
        </>
      )}
    </>
  );
}
