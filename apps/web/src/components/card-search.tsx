"use client";

import { type ReactNode, useEffect, useState } from "react";
import { ColorButtons } from "./color-buttons.tsx";
import { type FoundCard, FoundCards } from "./found-cards.tsx";

interface Results {
  query: string;
  total: number;
  page: number;
  cards: FoundCard[];
}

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
  // Otherwise everyone would start with the letter A.
  if (only === "commanders" && !filters.name.trim())
    params.set("sort", "newest");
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
          throw new Error(
            body.errors
              ? Object.values<string>(body.errors).join(". ")
              : body.error,
          );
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
  const checks = (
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
  );
  return (
    <section
      className={only ? "search browse" : "search"}
      aria-label="Find cards"
    >
      <h2 className={only === "commanders" ? "hidden" : undefined}>{title}</h2>
      <search>
        {field("name", "Card name", { type: "search" })}
        {only && <ColorButtons colors={colors} onColors={setColors} />}
        {!only && checks}
        <details>
          <summary>More filters</summary>
          {only && checks}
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
            ? `${results.total.toLocaleString("en")} ${only === "commanders" ? "commanders" : "cards"}${params.has("sort") ? ", newest first" : ""}`
            : "Searching…")}
      </p>
      <FoundCards
        cards={results?.cards ?? []}
        onShow={onShow}
        actions={actions}
        colorful={only === "commanders"}
      />
      {results && results.cards.length < results.total && (
        <button type="button" onClick={() => setPage(results.page + 1)}>
          Show more
        </button>
      )}
    </section>
  );
}
