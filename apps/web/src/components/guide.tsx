import { useEffect, useRef, useState } from "react";
import type { CardView } from "../card-view.ts";
import { explainOption, stepName } from "../explain-reason.ts";
import type { GuideView } from "../find-swaps.ts";
import { Mana } from "./mana.tsx";

/** Builds the deck one step at a time. After every change it plans the rest again. */
export function Guide({
  deckId,
  revision,
  saving,
  hasTheme,
  onShow,
  onAdd,
  onReject,
  onFinish,
}: {
  deckId: string;
  revision: number;
  saving: boolean;
  hasTheme: boolean;
  onShow: (card: CardView) => void;
  onAdd: (oracleId: string) => void;
  onReject: (oracleId: string) => void;
  onFinish: () => void;
}) {
  const [open, setOpen] = useState(false);
  /** Where the player is. `step` is one they opened by hand. */
  const [place, setPlace] = useState<{ step?: string; skip: string[] }>({
    skip: [],
  });
  const query = new URLSearchParams([
    ...(place.step ? [["step", place.step]] : []),
    ...place.skip.map((step) => ["skip", step]),
  ]).toString();
  const asked = `${revision} ${query}`;
  const [found, setFound] = useState<GuideView & { asked: string }>();
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(`/api/decks/${deckId}/guide?${query}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Status ${response.status}`);
        setFound({ ...(await response.json()), asked });
      } catch {
        if (!controller.signal.aborted)
          setFound({
            message: "Could not plan the next step. Close this and try again.",
            asked,
          });
      }
    })();
    return () => controller.abort();
  }, [open, deckId, query, asked]);

  // The button that was pressed often disappears, so keyboard users continue from the heading.
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!found || !moved.current) return;
    moved.current = false;
    heading.current?.focus();
  }, [found]);

  // The last step stays on screen while the next one loads, but its buttons do nothing.
  const waiting = saving || found?.asked !== asked;
  const act = (action: () => void) => ({
    type: "button" as const,
    "aria-disabled": waiting,
    onClick: () => {
      if (waiting) return;
      moved.current = true;
      action();
    },
  });
  const guide = found && "steps" in found ? found : undefined;
  const current = guide?.steps.find(({ step }) => step === guide.current);
  const next = (skip: string[]) => setPlace({ skip });

  return (
    <section className="problems guide" aria-label="Build step by step">
      <h2>Build step by step</h2>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setFound(undefined);
        }}
      >
        {open ? "Close the guide" : "Guide me"}
      </button>
      {open && !hasTheme && (
        <p>
          <b>No theme chosen.</b> The steps suit your deck better with one.
          Choose it under “What your cards do”.
        </p>
      )}
      <div role="status">
        {open && !found && <p className="note">Planning…</p>}
        {found && "message" in found && <p>{found.message}</p>}
      </div>
      {guide && (
        <div aria-busy={waiting}>
          <ol className="steps">
            {guide.steps.map(({ step, have, want }) => (
              <li key={step}>
                <button
                  {...act(() => setPlace({ ...place, step }))}
                  aria-current={step === guide.current ? "step" : undefined}
                >
                  {have >= want && "✓ "}
                  {stepName({ step })}{" "}
                  <small>
                    {have} of {want}
                    {have < want && place.skip.includes(step) && ", skipped"}
                  </small>
                </button>
              </li>
            ))}
          </ol>
          <h3 ref={heading} tabIndex={-1}>
            {current
              ? `${stepName(current)}: ${current.have} of about ${current.want}`
              : "No steps left"}
          </h3>
          {!current ? (
            <p>
              You skipped the steps that are left. Open one above, or let
              Arcanum finish the deck.
            </p>
          ) : guide.options.length === 0 ? (
            <p>
              {current.step === "lands"
                ? "Only basic lands are left to add. Arcanum can split them by the colors your cards need."
                : "No other card fits this step and your limits."}
            </p>
          ) : (
            <ul>
              {guide.options.map(({ card, reasons, owned, usd }) => (
                <li key={card.oracleId}>
                  <button type="button" onClick={() => onShow(card)}>
                    {card.name}
                  </button>{" "}
                  <Mana cost={card.faces[0]?.manaCost ?? ""} />{" "}
                  {!owned &&
                    (usd === null
                      ? "Price unknown. "
                      : `About $${usd.toFixed(2)}. `)}
                  {explainOption(reasons, current.step)}
                  <span className="try">
                    <button
                      {...act(() => onAdd(card.oracleId))}
                      className="primary"
                      aria-label={`Pick ${card.name}`}
                    >
                      Pick
                    </button>{" "}
                    <button
                      {...act(() => onReject(card.oracleId))}
                      aria-label={`Do not offer ${card.name} again`}
                    >
                      Not this one
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p>
            {current && current.have >= current.want ? (
              <button {...act(() => next(place.skip))}>
                Next unfinished step
              </button>
            ) : (
              current && (
                <button {...act(() => next([...place.skip, current.step]))}>
                  Skip this step
                </button>
              )
            )}{" "}
            <button {...act(onFinish)}>Finish the deck for me</button>
          </p>
          <p className="note">
            The numbers follow your deck and limits, and one card can count for
            several steps. “Undo” at the top takes back your last pick. Cards
            you turn down are listed under “Excluded”, where you can allow them
            again.
          </p>
        </div>
      )}
    </section>
  );
}
