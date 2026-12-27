"use client";

import type { Color } from "@arcanum/core";
import Link from "next/link";
import { useRef, useState } from "react";
import type { CardView } from "../card-view.ts";
import { removeDeck, sendEdit } from "../deck-actions.ts";
import type { DeckView } from "../deck-view.ts";
import type { DeckEdit } from "../edit-deck.ts";
import { explain } from "../explain.ts";
import type { ExportFormat } from "../export-deck.ts";
import { GROUPS, groupOf } from "../group-cards.ts";
import { BuildLimitsForm } from "./build-limits.tsx";
import { CardDetails } from "./card-details.tsx";
import { CardSearch } from "./card-search.tsx";
import { Guide } from "./guide.tsx";
import { Mana } from "./mana.tsx";
import { ManaReport } from "./mana-report.tsx";
import { ProblemList } from "./problem-list.tsx";
import { RoleReport } from "./role-report.tsx";
import { Swaps } from "./swaps.tsx";
import { WeakCards } from "./weak-cards.tsx";

const STATUS = {
  legal: "Legal deck",
  illegal: "Not legal yet",
  unverified: "Needs a manual check",
};
const COLORS: [Color, string][] = [
  ["W", "White"],
  ["U", "Blue"],
  ["B", "Black"],
  ["R", "Red"],
  ["G", "Green"],
];

export function Editor({ initial }: { initial: DeckView }) {
  const [deck, setDeck] = useState(initial);
  const [messages, setMessages] = useState<string[]>([]);
  const [saving, setSaving] = useState(0);
  const [shown, setShown] = useState<{ card: CardView; pinned: boolean }>();
  const [candidate, setCandidate] = useState<CardView>();
  const [view, setView] = useState<"deck" | "search">(
    initial.content.commanders.length > 0 ? "deck" : "search",
  );
  const [onlyLocked, setOnlyLocked] = useState(false);

  // Edits are sent one at a time, each based on the result of the one before, so fast clicks all count.
  const latest = useRef(initial);
  const queue = useRef(Promise.resolve());
  const edit = (change: DeckEdit) => {
    setSaving((n) => n + 1);
    queue.current = queue.current.then(async () => {
      try {
        const result = await sendEdit(
          latest.current.id,
          latest.current.revision,
          change,
        );
        if (result.deck) {
          latest.current = result.deck;
          setDeck(result.deck);
        }
        setMessages(result.ok ? result.notes : result.messages);
      } catch {
        setMessages([
          "Could not save that change. Check your connection and try again.",
        ]);
      } finally {
        setSaving((n) => n - 1);
      }
    });
  };

  const { content, validation } = deck;
  const nameOf = (id: string) =>
    deck.cards[id]?.name ?? "Card no longer in the catalog";
  const constraints = new Map(
    deck.constraints.map((constraint) => [constraint.oracleId, constraint]),
  );
  const quantities = new Map(
    content.cards.map((card) => [card.oracleId, card.quantity]),
  );
  const toFix = validation.issues.filter(
    (issue) => issue.severity !== "warning",
  );
  const warnings = validation.issues.filter(
    (issue) => issue.severity === "warning",
  );
  const problems = new Set(toFix.flatMap((issue) => issue.cards));
  const size =
    content.commanders.length +
    content.cards.reduce((sum, card) => sum + card.quantity, 0);
  // Basic lands are easy to come by, so they never count as missing.
  const missingOf = (oracleId: string, quantity: number) =>
    !deck.owned ||
    /^Basic .*\bLand\b/.test(deck.cards[oracleId]?.typeLine ?? "")
      ? 0
      : Math.max(0, quantity - (deck.owned[oracleId] ?? 0));
  const missing = [
    ...content.commanders.map((oracleId) => ({ oracleId, quantity: 1 })),
    ...content.cards,
  ].reduce((sum, card) => sum + missingOf(card.oracleId, card.quantity), 0);
  const show = (card: CardView, pinned: boolean) =>
    setShown((current) =>
      current?.pinned && !pinned ? current : { card, pinned },
    );
  const lead = (oracleIds: string[], replace: boolean) => {
    setCandidate(undefined);
    edit({ type: "commanders", oracleIds, replace });
  };

  const lockButton = (oracleId: string, quantity: number) => {
    const lock = constraints.get(oracleId);
    const locked = lock?.kind === "require";
    return (
      <button
        type="button"
        aria-pressed={locked}
        aria-label={`${locked ? "Unlock" : "Lock"} ${nameOf(oracleId)}`}
        onClick={() =>
          edit(
            locked
              ? { type: "unlock", oracleId }
              : { type: "lock", oracleId, quantity },
          )
        }
      >
        {locked
          ? `Locked${lock.quantity > 1 ? ` ×${lock.quantity}` : ""}`
          : "Lock"}
      </button>
    );
  };
  const nameButton = (oracleId: string, quantity = 0) => {
    const lacking = missingOf(oracleId, quantity);
    const card = deck.cards[oracleId];
    return (
      <button
        type="button"
        className="name"
        disabled={!card}
        onClick={() => card && show(card, true)}
        onMouseEnter={() => card && show(card, false)}
      >
        <span>{nameOf(oracleId)}</span>
        {lacking > 0 && (
          <small>
            {quantity > 1
              ? `Missing ${lacking} of ${quantity}`
              : "Not in your collection"}
          </small>
        )}
        {problems.has(oracleId) && (
          <small className="problem">Has a problem</small>
        )}
      </button>
    );
  };

  const searchActions = (card: CardView) => {
    const { oracleId, name } = card;
    const count = quantities.get(oracleId);
    if (content.commanders.includes(oracleId)) return <em>Commander</em>;
    if (content.companion === oracleId) return <em>Companion</em>;
    if (constraints.get(oracleId)?.kind === "exclude")
      return (
        <button
          type="button"
          aria-label={`Allow ${name} again`}
          onClick={() => edit({ type: "unlock", oracleId })}
        >
          Excluded
        </button>
      );
    return (
      <>
        {card.canLead && (
          <button
            type="button"
            aria-label={`Make ${name} the commander`}
            onClick={() =>
              content.commanders.length === 0
                ? lead([oracleId], false)
                : setCandidate(card)
            }
          >
            Commander
          </button>
        )}
        {card.canBeCompanion && content.commanders.length > 0 && (
          <button
            type="button"
            aria-label={`Make ${name} the companion`}
            onClick={() => edit({ type: "companion", oracleId })}
          >
            Companion
          </button>
        )}
        {!count && (
          <button
            type="button"
            aria-label={`Exclude ${name}`}
            onClick={() => edit({ type: "exclude", oracleId })}
          >
            Exclude
          </button>
        )}
        <button
          type="button"
          className="primary"
          aria-label={`Add ${name}`}
          onClick={() => edit({ type: "change", oracleId, by: 1 })}
        >
          {count ? `Add (${count})` : "Add"}
        </button>
      </>
    );
  };

  const visible = content.cards.filter(
    (card) => !onlyLocked || constraints.get(card.oracleId)?.kind === "require",
  );
  const groups = GROUPS.map((group) => ({
    group,
    cards: visible
      .filter(
        (card) => groupOf(deck.cards[card.oracleId]?.typeLine ?? "") === group,
      )
      .sort((a, b) => nameOf(a.oracleId).localeCompare(nameOf(b.oracleId))),
  })).filter(({ cards }) => cards.length > 0);
  const excluded = deck.constraints.filter(
    (constraint) => constraint.kind === "exclude",
  );
  const colorChoosers = content.commanders.filter(
    (id) =>
      content.chosenColors?.[id] ||
      validation.issues.some(
        (issue) =>
          issue.code === "missing_color_choice" && issue.cards.includes(id),
      ),
  );

  return (
    <div className="editor" data-view={view}>
      <header className="bar">
        <Link href="/">Decks</Link>
        <h1>{deck.name}</h1>
        <output aria-label="Deck status">
          <b>{size} / 100</b>{" "}
          <span data-status={validation.status}>
            {STATUS[validation.status]}
          </span>
          <small>{saving > 0 ? "Saving…" : "Saved"}</small>
        </output>
        <button
          type="button"
          disabled={!deck.canUndo}
          onClick={() => edit({ type: "undo" })}
        >
          Undo
        </button>
      </header>
      <fieldset className="switch">
        <legend className="hidden">Show</legend>
        {(["search", "deck"] as const).map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={view === name}
            onClick={() => setView(name)}
          >
            {name === "search" ? "Find cards" : "Deck"}
          </button>
        ))}
      </fieldset>
      <div className="alerts" role="alert">
        {messages.map((message) => (
          <p key={message}>{message}</p>
        ))}
        {messages.length > 0 && (
          <button type="button" onClick={() => setMessages([])}>
            Dismiss
          </button>
        )}
      </div>
      {candidate && (
        <section className="confirm" aria-label="Change commander">
          <p>
            {content.commanders.map(nameOf).join(" and ")}{" "}
            {content.commanders.length > 1 ? "lead" : "leads"} this deck. What
            should {candidate.name} do?
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => lead([candidate.oracleId], true)}
          >
            Replace
          </button>
          {content.commanders.length === 1 && (
            <button
              type="button"
              onClick={() =>
                lead([...content.commanders, candidate.oracleId], false)
              }
            >
              Lead together
            </button>
          )}
          <button type="button" onClick={() => setCandidate(undefined)}>
            Cancel
          </button>
        </section>
      )}
      <main>
        <CardSearch
          identity={validation.colorIdentity.join("") || "C"}
          hasCommander={content.commanders.length > 0}
          hasCollection={deck.owned !== null}
          onShow={show}
          actions={searchActions}
        />
        <section className="deck" aria-label="Deck">
          <h2>{content.commanders.length > 1 ? "Commanders" : "Commander"}</h2>
          {content.commanders.length === 0 && (
            <p className="note">None yet. Find one and press “Commander”.</p>
          )}
          <ul className="cards">
            {content.commanders.map((id) => (
              <li key={id}>
                {nameButton(id, 1)}
                <Mana cost={deck.cards[id]?.faces[0]?.manaCost ?? ""} />
                <span className="actions">
                  {colorChoosers.includes(id) && (
                    <select
                      aria-label={`Color for ${nameOf(id)}`}
                      value={content.chosenColors?.[id] ?? ""}
                      onChange={(event) =>
                        edit({
                          type: "chooseColor",
                          oracleId: id,
                          color: event.target.value as Color,
                        })
                      }
                    >
                      <option value="" disabled>
                        Choose a color
                      </option>
                      {COLORS.map(([color, name]) => (
                        <option key={color} value={color}>
                          {name}
                        </option>
                      ))}
                    </select>
                  )}
                  {content.commanders.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove ${nameOf(id)}`}
                      onClick={() =>
                        lead(
                          content.commanders.filter((other) => other !== id),
                          true,
                        )
                      }
                    >
                      Remove
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>

          {content.companion && (
            <>
              <h2>Companion</h2>
              <ul className="cards">
                <li>
                  {nameButton(content.companion, 1)}
                  <span className="actions">
                    <button
                      type="button"
                      aria-label={`Remove companion ${nameOf(content.companion)}`}
                      onClick={() =>
                        edit({ type: "companion", oracleId: null })
                      }
                    >
                      Remove
                    </button>
                  </span>
                </li>
              </ul>
            </>
          )}
          {toFix.length > 0 && (
            <details open={size >= 100}>
              <summary>
                {toFix.length} {toFix.length === 1 ? "thing" : "things"} to fix
              </summary>
              <ul>
                {toFix.map((issue) => (
                  <li key={issue.message}>{issue.message}</li>
                ))}
              </ul>
            </details>
          )}
          {warnings.length > 0 && (
            <details open>
              <summary>Good to know</summary>
              <ul>
                {warnings.map((issue) => (
                  <li key={issue.message}>{issue.message}</li>
                ))}
              </ul>
            </details>
          )}
          {deck.lockConflicts.length > 0 && (
            <details open>
              <summary>Locks that do not fit a legal deck</summary>
              <ul>
                {deck.lockConflicts.map((conflict) => (
                  <li key={conflict.message}>{explain(conflict)}</li>
                ))}
              </ul>
            </details>
          )}

          {deck.owned && (
            <p className="note">
              {missing === 0
                ? "You own every card in this deck, not counting basic lands."
                : `You are missing ${missing} ${missing === 1 ? "card" : "cards"}, not counting basic lands.`}
            </p>
          )}
          {deck.problems && (
            <>
              <ProblemList problems={deck.problems} nameOf={nameOf} />
              <WeakCards
                deckId={deck.id}
                revision={deck.revision}
                hasTheme={content.theme !== undefined}
                cards={deck.cards}
                onShow={(card) => show(card, true)}
                onSwap={(oracleId, next) =>
                  edit({ type: "swap", oracleId, for: next.oracleId })
                }
              />
            </>
          )}
          {!deck.problems && deck.roles && content.commanders.length > 0 && (
            <Guide
              deckId={deck.id}
              revision={deck.revision}
              saving={saving > 0}
              hasTheme={content.theme !== undefined}
              onShow={(card) => show(card, true)}
              onAdd={(oracleId) => edit({ type: "change", oracleId, by: 1 })}
              onReject={(oracleId) => edit({ type: "exclude", oracleId })}
              onFinish={() => edit({ type: "build" })}
            />
          )}
          {size > 0 && <ManaReport mana={deck.mana} nameOf={nameOf} />}
          {size > 0 && deck.roles && (
            <RoleReport
              analysis={deck.roles}
              theme={content.theme}
              onTheme={(theme) => edit({ type: "theme", theme })}
              lands={deck.mana.lands}
              nameOf={nameOf}
            />
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={onlyLocked}
              onChange={(event) => setOnlyLocked(event.target.checked)}
            />
            Show only locked cards
          </label>
          {groups.map(({ group, cards }) => (
            <section key={group}>
              <h2>
                {group}{" "}
                <small>
                  {cards.reduce((sum, card) => sum + card.quantity, 0)}
                </small>
              </h2>
              <ul className="cards">
                {cards.map(({ oracleId, quantity }) => (
                  <li key={oracleId}>
                    <span className="count">{quantity}</span>
                    {nameButton(oracleId, quantity)}
                    <Mana
                      cost={deck.cards[oracleId]?.faces[0]?.manaCost ?? ""}
                    />
                    <span className="actions">
                      {lockButton(oracleId, quantity)}
                      <button
                        type="button"
                        aria-label={`Remove one ${nameOf(oracleId)}`}
                        onClick={() =>
                          edit({ type: "change", oracleId, by: -1 })
                        }
                      >
                        −
                      </button>
                      <button
                        type="button"
                        aria-label={`Add one ${nameOf(oracleId)}`}
                        onClick={() =>
                          edit({ type: "change", oracleId, by: 1 })
                        }
                      >
                        +
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {excluded.length > 0 && (
            <section>
              <h2>Excluded</h2>
              <ul className="cards">
                {excluded.map(({ oracleId }) => (
                  <li key={oracleId}>
                    {nameButton(oracleId)}
                    <span className="actions">
                      <button
                        type="button"
                        aria-label={`Allow ${nameOf(oracleId)} again`}
                        onClick={() => edit({ type: "unlock", oracleId })}
                      >
                        Allow again
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <BuildLimitsForm
            limits={deck.limits}
            saving={saving > 0}
            check={deck.buildCheck}
            pricesFrom={deck.pricesFrom}
            onChange={(limits) => edit({ type: "limits", limits })}
            onBuild={() => edit({ type: "build" })}
          />
          <Export deck={deck} />
          <History
            deck={deck}
            onRestore={(version) => edit({ type: "restore", version })}
          />
          <Manage
            key={deck.name}
            deck={deck}
            onRename={(name) => edit({ type: "rename", name })}
            onError={(message) => setMessages([message])}
          />
        </section>
        {shown && (
          <div className="preview" data-pinned={shown.pinned}>
            <CardDetails
              card={shown.card}
              reasons={deck.reasons[shown.card.oracleId]}
              onClose={() => setShown(undefined)}
            >
              {quantities.has(shown.card.oracleId) &&
                !/^Basic .*\bLand\b/.test(shown.card.typeLine) && (
                  <Swaps
                    key={`${shown.card.oracleId} ${deck.revision}`}
                    deckId={deck.id}
                    card={shown.card}
                    onSwap={(next) => {
                      edit({
                        type: "swap",
                        oracleId: shown.card.oracleId,
                        for: next.oracleId,
                      });
                      setShown({ card: next, pinned: true });
                    }}
                  />
                )}
            </CardDetails>
          </div>
        )}
      </main>
    </div>
  );
}

function Export({ deck }: { deck: DeckView }) {
  const [copied, setCopied] = useState("");
  const link = (format: ExportFormat) =>
    `/api/decks/${deck.id}/export?format=${format}`;
  const copy = async () => {
    try {
      const response = await fetch(link("text"));
      if (!response.ok) throw new Error("Export failed");
      await navigator.clipboard.writeText(await response.text());
      setCopied("Copied. Paste it into another deck site.");
    } catch {
      setCopied("Could not copy. Download the text file instead.");
    }
  };
  return (
    <details>
      <summary>Export</summary>
      {deck.validation.status !== "legal" && (
        <p className="note">
          This deck is not a complete legal deck yet. You can still export it.
        </p>
      )}
      <p className="links">
        <button type="button" onClick={copy}>
          Copy as text
        </button>
        <a href={link("text")} download>
          Text file
        </a>
        <a href={link("csv")} download>
          Spreadsheet (CSV)
        </a>
        <a href={link("backup")} download>
          Full backup
        </a>
      </p>
      <p role="status">{copied}</p>
      <p className="note">
        Only the full backup keeps your theme, locks, exclusions and limits.
        Open it from “New deck” to restore it. History is not included.
      </p>
    </details>
  );
}

function History({
  deck,
  onRestore,
}: {
  deck: DeckView;
  onRestore: (version: number) => void;
}) {
  return (
    <details>
      <summary>History</summary>
      <ul className="cards">
        {deck.history.map(({ number, summary }) => (
          <li key={number}>
            <span className="name">
              {number}. {summary}
            </span>
            <span className="actions">
              {number === deck.version ? (
                <em>Showing</em>
              ) : (
                <button
                  type="button"
                  aria-label={`Go to version ${number}`}
                  onClick={() => onRestore(number)}
                >
                  Go to this
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Manage({
  deck,
  onRename,
  onError,
}: {
  deck: DeckView;
  onRename: (name: string) => void;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState(deck.name);
  const [deleting, setDeleting] = useState(false);
  return (
    <details>
      <summary>Rename or delete</summary>
      <form
        className="inline"
        onSubmit={(event) => {
          event.preventDefault();
          onRename(name);
        }}
      >
        <label>
          Deck name
          <input
            value={name}
            required
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <button type="submit">Rename</button>
      </form>
      {deleting ? (
        <p>
          This deletes the deck and its history for good.{" "}
          <button
            type="button"
            className="danger"
            onClick={async () =>
              onError(await removeDeck(deck.id, deck.revision))
            }
          >
            Delete for good
          </button>{" "}
          <button type="button" onClick={() => setDeleting(false)}>
            Keep it
          </button>
        </p>
      ) : (
        <button
          type="button"
          className="danger"
          onClick={() => setDeleting(true)}
        >
          Delete deck
        </button>
      )}
    </details>
  );
}
