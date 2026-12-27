"use client";

import { type ReactNode, useEffect, useState } from "react";
import type { CardView } from "../card-view.ts";
import { Mana } from "./mana.tsx";

export type FoundCard = CardView & { owned: number };

interface Results {
  query: string;
  total: number;
  page: number;
  cards: FoundCard[];
}

export function CardSearch({
  identity,
  hasCommander,
  hasCollection,
  onShow,
  actions,
}: {
  /** The deck's colors, such as "WU", or "C" for colorless. */
  identity: string;
  hasCommander: boolean;
  hasCollection: boolean;
  onShow: (card: CardView, pinned: boolean) => void;
  actions: (card: FoundCard) => ReactNode;
}) {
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
  const commander = commandersOnly ?? !hasCommander;
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<Results>();
  const [error, setError] = useState("");

  const params = new URLSearchParams(filters);
  if (hasCommander && fitsColors) params.set("identity", identity);
  if (commander) params.set("commander", "true");
  if (hasCollection && ownedOnly) params.set("owned", "true");
  if (upcoming) params.set("includeUpcoming", "true");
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
      <search>
        {field("name", "Card name", { type: "search" })}
        <div className="fields">
          {field("type", "Type", { placeholder: "goblin" })}
          {field("text", "Rules text", { placeholder: "draw a card" })}
          {field("maxManaValue", "Max mana value", {
            type: "number",
            min: 0,
            max: 99,
          })}
        </div>
        <div className="checks">
          <label>
            <input
              type="checkbox"
              checked={commander}
              onChange={(event) => setCommandersOnly(event.target.checked)}
            />
            Only commanders
          </label>
          {hasCommander && (
            <label>
              <input
                type="checkbox"
                checked={fitsColors}
                onChange={(event) => setFitsColors(event.target.checked)}
              />
              Only cards in my colors
            </label>
          )}
          <label>
            <input
              type="checkbox"
              checked={upcoming}
              onChange={(event) => setUpcoming(event.target.checked)}
            />
            Include cards that are not out yet
          </label>
          {hasCollection && (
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
      </search>
      <p role="status" className="note">
        {error ||
          (results
            ? `${results.total.toLocaleString("en")} cards`
            : "Searching…")}
      </p>
      <ul className="cards">
        {results?.cards.map((card) => (
          <li key={card.oracleId}>
            <button
              type="button"
              className="name"
              onClick={() => onShow(card, true)}
              onMouseEnter={() => onShow(card, false)}
            >
              <span>{card.name}</span>
              <small>
                {card.typeLine}
                {card.releasesOn && ` · Not out until ${card.releasesOn}`}
                {card.owned > 0 && ` · You own ${card.owned}`}
              </small>
            </button>
            <Mana cost={card.faces[0]?.manaCost ?? ""} />
            <span className="actions">{actions(card)}</span>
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
