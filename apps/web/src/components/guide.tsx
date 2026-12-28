import type { BuildReason, ThemeId } from "@arcanum/core";
import { useEffect, useRef, useState } from "react";
import type { CardView } from "../card-view.ts";
import { explainOption, stepName } from "../explain-reason.ts";
import type { GuideView } from "../find-swaps.ts";
import { CardImage } from "./card-image.tsx";
import { usePeek } from "./card-peek.tsx";
import { priceText, rulesOf } from "./card-text.tsx";
import { Mana, RulesText } from "./mana.tsx";
import { ThemePicker } from "./theme-picker.tsx";
import { SETTLE } from "./use-advice.ts";

/** Builds the deck one step at a time. After every change it plans the rest again. */
export function Guide({
  deckId,
  revision,
  saving,
  theme,
  onTheme,
  onShow,
  onAdd,
  onReject,
  onFinish,
}: {
  deckId: string;
  revision: number;
  saving: boolean;
  theme: ThemeId | undefined;
  onTheme: (theme: ThemeId | null) => void;
  onShow: (card: CardView, usd?: number) => void;
  /** `reasons` say why it was offered, to keep with the card. */
  onAdd: (oracleId: string, reasons: BuildReason[]) => void;
  onReject: (oracleId: string) => void;
  onFinish: () => void;
}) {
  const peek = usePeek();
  /** Where the player is. `step` is one they opened by hand. */
  const [place, setPlace] = useState<{
    step?: string;
    skip: string[];
    /** Offer more cards than usual for `step`. */
    more?: boolean;
  }>({
    skip: [],
  });
  const query = new URLSearchParams([
    ...(place.step ? [["step", place.step]] : []),
    ...(place.more ? [["more", "true"]] : []),
    ...place.skip.map((step) => ["skip", step]),
  ]).toString();
  const asked = `${revision} ${query}`;
  const [found, setFound] = useState<GuideView & { asked: string }>();
  useEffect(() => {
    if (saving) return;
    const controller = new AbortController();
    // Planning takes the server a moment, so quick edits in a row are planned for once.
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/decks/${deckId}/guide?${query}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Status ${response.status}`);
        setFound({ ...(await response.json()), asked });
      } catch {
        if (!controller.signal.aborted)
          setFound({
            message:
              "Could not plan the next step. Reload the page to try again.",
            asked,
          });
      }
    }, SETTLE);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [saving, deckId, query, asked]);

  // The button that was pressed often disappears, so keyboard users continue from the heading.
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const list = useRef<HTMLUListElement>(null);
  const steps = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (!found || !moved.current) return;
    moved.current = false;
    heading.current?.focus();
    // The new choices start from the first one again.
    list.current?.scrollTo({ left: 0 });
  }, [found]);
  // The step being worked on stays in sight in the row of steps.
  const step = found && "steps" in found ? found.current : null;
  useEffect(() => {
    const row = steps.current;
    const at = step && row?.querySelector<HTMLElement>("[aria-current]");
    if (row && at) row.scrollLeft = at.offsetLeft - row.offsetLeft - 40;
  }, [step]);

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
  // On a phone the cards are in a row. Moving to one with the keyboard brings in the whole card.
  const bringIn = {
    onFocus: ({ currentTarget }: { currentTarget: HTMLElement }) => {
      if (!currentTarget.matches(":focus-visible")) return;
      // The browser scrolls a little by itself first.
      requestAnimationFrame(() => {
        const card = currentTarget.closest("li")?.getBoundingClientRect();
        const row = list.current?.getBoundingClientRect();
        if (!list.current || !card || !row) return;
        // Not scrollBy, which moves on to the next card however small the step.
        list.current.scrollLeft +=
          card.x + card.width / 2 - row.x - row.width / 2;
      });
    },
  };
  const guide = found && "steps" in found ? found : undefined;
  const current = guide?.steps.find(({ step }) => step === guide.current);
  const next = (skip: string[]) => setPlace({ skip });

  return (
    <section className="guide" aria-label="Build step by step">
      {!theme && (
        <p className="hint">
          <b>Choose a theme</b> so the steps suit your deck.{" "}
          <ThemePicker
            theme={theme}
            label="Theme for the guide"
            onTheme={onTheme}
          />
        </p>
      )}
      <div role="status">
        {!found && <p className="note">Planning…</p>}
        {found && "message" in found && <p>{found.message}</p>}
      </div>
      {guide && (
        <div aria-busy={waiting}>
          <ol className="steps" ref={steps}>
            {guide.steps.map(({ step, have, want }) => (
              <li key={step}>
                <button
                  {...act(() => setPlace({ skip: place.skip, step }))}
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
          <h2 ref={heading} tabIndex={-1}>
            {current
              ? `${stepName(current)}: ${current.have} of about ${current.want}`
              : "No steps left"}
          </h2>
          {current && (
            <progress
              aria-hidden
              value={Math.min(current.have, current.want)}
              max={current.want}
            />
          )}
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
            <ul className="offers" ref={list}>
              {guide.options.map(({ card, reasons, owned, usd }) => (
                <li key={card.oracleId}>
                  <span {...peek(card)}>
                    <CardImage card={card} size="normal" />
                  </span>
                  <div>
                    <p className="title">
                      <button
                        type="button"
                        className="open"
                        {...bringIn}
                        onClick={() => onShow(card, usd ?? undefined)}
                      >
                        {card.name}
                      </button>
                      <Mana cost={card.faces[0]?.manaCost ?? ""} />
                    </p>
                    <p className="rules short-rules">
                      <RulesText text={rulesOf(card)} />
                    </p>
                    <p className="why">
                      {!owned && <b>{priceText(usd)} </b>}
                      {explainOption(reasons, current.step)}
                    </p>
                    <p className="answer">
                      <button
                        {...act(() => onReject(card.oracleId))}
                        {...bringIn}
                        aria-label={`Not this: ${card.name}`}
                      >
                        Not this
                      </button>
                      <button
                        {...act(() => onAdd(card.oracleId, reasons))}
                        {...bringIn}
                        className="primary"
                        aria-label={`Pick ${card.name}`}
                      >
                        Pick
                      </button>
                    </p>
                  </div>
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
            {current && guide.more && !place.more && (
              <button
                {...act(() =>
                  setPlace({
                    skip: place.skip,
                    step: current.step,
                    more: true,
                  }),
                )}
              >
                More choices
              </button>
            )}{" "}
            <button {...act(onFinish)}>Finish the deck for me</button>
          </p>
          <p className="note">
            The numbers follow your deck and limits, and one card can count for
            several steps. “Undo” at the top takes back your last pick. Cards
            you turn down are listed under “More”, where you can allow them
            again.
          </p>
        </div>
      )}
    </section>
  );
}
