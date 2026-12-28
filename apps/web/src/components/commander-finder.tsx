"use client";

import type { ThemeId } from "@arcanum/core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { CommandersView } from "../find-commanders.ts";
import { MOST_FAVORITES } from "../most-favorites.ts";
import { ColorButtons } from "./color-buttons.tsx";
import { type FoundCard, FoundCards } from "./found-cards.tsx";
import { ThemePicker } from "./theme-picker.tsx";
import { useAdvice } from "./use-advice.ts";

/** What a new deck should have besides its commander. */
export interface DeckWishes {
  cards: { oracleId: string; name: string }[];
  theme: ThemeId | undefined;
}

/** Suggests commanders for cards, a theme, colors or the player's collection. */
export function CommanderFinder({
  hasCollection,
  wishes,
  onWishes,
  onShow,
  actions,
}: {
  hasCollection: boolean;
  wishes: DeckWishes;
  onWishes: (wishes: DeckWishes) => void;
  onShow: (card: FoundCard) => void;
  actions: (card: FoundCard) => ReactNode;
}) {
  const { cards, theme } = wishes;
  const [colors, setColors] = useState("");
  const [collection, setCollection] = useState(false);
  const [ownedOnly, setOwnedOnly] = useState(false);
  const params = new URLSearchParams(
    cards.map(({ oracleId }) => ["card", oracleId]),
  );
  if (theme) params.set("theme", theme);
  if (colors) params.set("identity", colors);
  if (collection) params.set("collection", "true");
  const asked = params.size > 0;
  if (ownedOnly) params.set("owned", "true");
  const { advice: found, retry } = useAdvice<CommandersView>(
    `/api/commanders?${params}`,
    0,
    asked,
  );
  const commanders = found && "commanders" in found ? found : undefined;
  return (
    <section className="search finder" aria-label="Find a commander">
      <h2>What do you want to play?</h2>
      <p className="note">Fill in any of these. Commanders appear below.</p>
      <CardWishes
        cards={cards}
        onCards={(next) => onWishes({ ...wishes, cards: next })}
      />
      <div>
        <span aria-hidden="true">Theme</span>
        <ThemePicker
          label="Theme"
          theme={theme}
          onTheme={(next) => onWishes({ ...wishes, theme: next ?? undefined })}
        />
      </div>
      <ColorButtons colors={colors} onColors={setColors} />
      {hasCollection && (
        <div className="checks">
          <label>
            <input
              type="checkbox"
              checked={collection}
              onChange={(event) => setCollection(event.target.checked)}
            />
            Commanders that fit the cards I own
          </label>
          <label>
            <input
              type="checkbox"
              checked={ownedOnly}
              onChange={(event) => setOwnedOnly(event.target.checked)}
            />
            Only commanders I own
          </label>
        </div>
      )}
      <p role="status" className="note">
        {!asked
          ? "Add a card or choose something above to see commanders."
          : !found
            ? "Looking…"
            : "message" in found
              ? found.message
              : (found.note ??
                `The ${found.commanders.length} that fit best, by what the cards do.`)}
      </p>
      {retry && (
        <button type="button" onClick={retry}>
          Try again
        </button>
      )}
      {commanders && (
        <FoundCards
          cards={commanders.commanders}
          onShow={onShow}
          actions={actions}
          note={({ why }) =>
            why.length > 0 && <p className="why">{why.join(" ")}</p>
          }
          colorful
          partnerOf={({ partner }) => partner}
        />
      )}
    </section>
  );
}

/** Picks cards by name. */
function CardWishes({
  cards,
  onCards,
}: {
  cards: DeckWishes["cards"];
  onCards: (cards: DeckWishes["cards"]) => void;
}) {
  const [name, setName] = useState("");
  const [matches, setMatches] = useState<FoundCard[]>();
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const query = name.trim();
  useEffect(() => {
    setError("");
    if (query.length < 2) {
      setMatches(undefined);
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/cards/search?${new URLSearchParams({ name: query })}`,
          { signal: abort.signal },
        );
        if (!response.ok) throw new Error(`Status ${response.status}`);
        setMatches((await response.json()).cards);
      } catch {
        if (!abort.signal.aborted) setError("Search failed. Try again.");
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query]);
  const offered = matches
    ?.filter((match) => !cards.some((card) => card.oracleId === match.oracleId))
    .slice(0, 6);
  const full = cards.length >= MOST_FAVORITES;
  return (
    <div className="wishes">
      <label>
        Cards you want in the deck (up to {MOST_FAVORITES})
        <input
          ref={input}
          type="search"
          value={name}
          maxLength={100}
          readOnly={full}
          placeholder={full ? "That is the most" : "Blood Artist"}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <p role="status" className="note">
        {error || (offered?.length === 0 && "No cards with that name.")}
      </p>
      {offered && offered.length > 0 && (
        <ul aria-label="Matching cards">
          {offered.map(({ oracleId, name: match }) => (
            <li key={oracleId}>
              <button
                type="button"
                aria-label={`Add ${match}`}
                onClick={() => {
                  onCards([...cards, { oracleId, name: match }]);
                  setName("");
                  input.current?.focus();
                }}
              >
                + {match}
              </button>
            </li>
          ))}
        </ul>
      )}
      {cards.length > 0 && (
        <ul aria-label="Cards you want">
          {cards.map((card) => (
            <li key={card.oracleId}>
              <button
                type="button"
                aria-label={`Remove ${card.name}`}
                className="picked"
                onClick={() => {
                  onCards(cards.filter((each) => each !== card));
                  input.current?.focus();
                }}
              >
                {card.name} <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
