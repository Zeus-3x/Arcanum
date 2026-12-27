"use client";

import { type ReactNode, useEffect, useState } from "react";
import type { CardView } from "../card-view.ts";
import { CardImage } from "./card-image.tsx";
import { usePeek } from "./card-peek.tsx";
import { priceText, rulesOf } from "./card-text.tsx";
import { Mana, RulesText } from "./mana.tsx";

export type FoundCard = CardView & { owned: number; usd: number | null };

interface Results {
  query: string;
  total: number;
  page: number;
  cards: FoundCard[];
}

const COLORS = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
};

export function CardSearch({
  title = "Add cards",
  only,
  identity,
  hasCommander,
  hasCollection,
  onShow,
  actions,
}: {
  title?: string;
  /** Search only these, outside a deck. */
  only?: "commanders" | "owned";
  /** The deck's colors, such as "WU", or "C" for colorless. */
  identity: string;
  hasCommander: boolean;
  hasCollection: boolean;
  onShow: (card: FoundCard) => void;
  actions: (card: FoundCard) => ReactNode;
}) {
  const peek = usePeek();
  const [filters, setFilters] = useState({
    name: "",
    type: "",
    text: "",
    maxManaValue: "",
  });
  const [fitsColors, setFitsColors] = useState(true);
  // Until there is a commander, finding one is the usual first step.
  const [commandersOnly, setCommandersOnly] = useState<boolean>();
  const [upcoming, setUpcoming] = useState(false);
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [colors, setColors] = useState("");
  const commander = only
    ? only === "commanders"
    : (commandersOnly ?? !hasCommander);
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<Results>();
  const [error, setError] = useState("");

  const params = new URLSearchParams(filters);
  if (hasCommander && fitsColors) params.set("identity", identity);
  if (commander) params.set("commander", "true");
  if (hasCollection && ownedOnly) params.set("owned", "true");
  if (only && colors) params.set("identity", colors);
  if (only === "owned") {
    params.set("owned", "true");
    params.set("includeNotLegal", "true");
  }
  if (upcoming || only === "owned") params.set("includeUpcoming", "true");
  const query = params.toString();
  // A new search starts again from the first page.
  const wanted = results?.query === query ? page : 1;

  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/cards/search?${query}&page=${wanted}`,
          { signal: abort.signal },
        );
        const body = await response.json();
        if (!response.ok)
          throw new Error(Object.values<string>(body.errors).join(". "));
        setError("");
        setPage(wanted);
        setResults((previous) => ({
          query,
          total: body.total,
          page: wanted,
          cards:
            wanted > 1 && previous?.query === query
              ? [
                  ...previous.cards.slice(0, (wanted - 1) * body.pageSize),
                  ...body.cards,
                ]
              : body.cards,
        }));
      } catch (reason) {
        if (!abort.signal.aborted)
          setError(reason instanceof Error ? reason.message : "Search failed");
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, wanted]);

  const field = (key: keyof typeof filters, label: string, extra = {}) => (
    <label>
      {label}
      <input
        value={filters[key]}
        maxLength={100}
        onChange={(event) =>
          setFilters({ ...filters, [key]: event.target.value })
        }
        {...extra}
      />
    </label>
  );
  return (
    <section className="search" aria-label="Find cards">
      <h2>{title}</h2>
      <search>
        {field("name", "Card name", { type: "search" })}
        {only && (
          <fieldset className="colors">
            <legend>Fits in these colors</legend>
            {Object.entries(COLORS).map(([color, label]) => (
              <button
                key={color}
                type="button"
                aria-label={label}
                aria-pressed={colors.includes(color)}
                onClick={() =>
                  setColors(
                    colors.includes(color)
                      ? colors.replace(color, "")
                      : colors + color,
                  )
                }
              >
                <Mana cost={`{${color}}`} />
              </button>
            ))}
          </fieldset>
        )}
        <div className="checks">
          {!only && (
            <label>
              <input
                type="checkbox"
                checked={commander}
                onChange={(event) => setCommandersOnly(event.target.checked)}
              />
              Only commanders
            </label>
          )}
          {!only && hasCommander && (
            <label>
              <input
                type="checkbox"
                checked={fitsColors}
                onChange={(event) => setFitsColors(event.target.checked)}
              />
              Only cards in my colors
            </label>
          )}
          {only !== "owned" && (
            <label>
              <input
                type="checkbox"
                checked={upcoming}
                onChange={(event) => setUpcoming(event.target.checked)}
              />
              Include cards that are not out yet
            </label>
          )}
          {only !== "owned" && hasCollection && (
            <label>
              <input
                type="checkbox"
                checked={ownedOnly}
                onChange={(event) => setOwnedOnly(event.target.checked)}
              />
              Only cards I own
            </label>
          )}
        </div>
        <details>
          <summary>More filters</summary>
          <div className="fields">
            {field("type", "Type", { placeholder: "goblin" })}
            {field("text", "Rules text", { placeholder: "draw a card" })}
            {field("maxManaValue", "Max mana value", {
              type: "number",
              min: 0,
              max: 99,
            })}
          </div>
        </details>
      </search>
      <p role="status" className="note">
        {error ||
          (results
            ? `${results.total.toLocaleString("en")} cards`
            : "Searching…")}
      </p>
      <ul className="finds">
        {results?.cards.map((card) => (
          <li key={card.oracleId}>
            <span {...peek(card)}>
              <CardImage card={card} />
            </span>
            <div>
              <p className="title">
                <button
                  type="button"
                  className="open"
                  onClick={() => onShow(card)}
                >
                  {card.name}
                </button>
                <Mana cost={card.faces[0]?.manaCost ?? ""} />
              </p>
              <p className="type">{card.typeLine}</p>
              <p className="rules short-rules">
                <RulesText text={rulesOf(card)} />
              </p>
              <p className="foot">
                <small>
                  {priceText(card.usd)}
                  {card.releasesOn && ` · Not out until ${card.releasesOn}`}
                  {card.owned > 0 && ` · You own ${card.owned}`}
                </small>
                <span className="actions">{actions(card)}</span>
              </p>
            </div>
          </li>
        ))}
      </ul>
      {results && results.cards.length < results.total && (
        <button type="button" onClick={() => setPage(results.page + 1)}>
          Show more
        </button>
      )}
    </section>
  );
}
