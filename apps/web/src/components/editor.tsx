"use client";

import type { Color } from "@arcanum/core";
import Link from "next/link";
import { type ReactNode, useRef, useState } from "react";
import { accentOf } from "../accent.ts";
import type { CardView } from "../card-view.ts";
import { sendEdit } from "../deck-actions.ts";
import type { DeckView } from "../deck-view.ts";
import type { DeckEdit } from "../edit-deck.ts";
import { explain } from "../explain.ts";
import { BuildLimitsForm } from "./build-limits.tsx";
import { BuyCards } from "./buy-cards.tsx";
import { CardDetails } from "./card-details.tsx";
import { CardImage } from "./card-image.tsx";
import { CardPeek } from "./card-peek.tsx";
import { CardSearch } from "./card-search.tsx";
import { closeSheet, useCovered, useKeptFocus } from "./card-sheet.ts";
import { priceText } from "./card-text.tsx";
import { Combos } from "./combos.tsx";
import { Export, History, Manage } from "./deck-files.tsx";
import { DeckTable } from "./deck-table.tsx";
import type { FoundCard } from "./found-cards.tsx";
import { Guide } from "./guide.tsx";
import { Mana } from "./mana.tsx";
import { ManaReport } from "./mana-report.tsx";
import { Packages } from "./packages.tsx";
import { ProblemList } from "./problem-list.tsx";
import { RoleReport } from "./role-report.tsx";
import { Swaps } from "./swaps.tsx";
import { ThemePicker } from "./theme-picker.tsx";
import { inVersion } from "./versions.tsx";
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

/** Beside the deck on a wide screen. On a phone each fills the screen, and so does the deck. */
type Place = "add" | "guide" | "stats" | "more";
const ICONS: Record<Place | "deck", string> = {
  deck: "M7 4h11v15H7zM4 7v14h11",
  add: "M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12M15 15l5 5",
  guide: "M4 19 19 4M13 4h6v6M4 9V5M2 7h4M18 19v-4M16 17h4",
  stats: "M4 20V11M10 20V4M16 20v-7M21 20H2",
  more: "M5 12h.01M12 12h.01M19 12h.01",
};

export function Editor({ initial }: { initial: DeckView }) {
  const [deck, setDeck] = useState(initial);
  const [messages, setMessages] = useState<string[]>([]);
  const [saving, setSaving] = useState(0);
  const [shown, setShown] = useState<{ card: CardView; usd?: number | null }>();
  const [candidate, setCandidate] = useState<CardView>();
  const [place, setPlace] = useState<Place>(
    initial.content.commanders.length > 0 ? "guide" : "add",
  );
  /** Only matters on a phone. */
  const [onDeck, setOnDeck] = useState(initial.content.cards.length > 0);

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
  const toBuyOf = (oracleId: string, quantity: number) =>
    /^Basic .*\bLand\b/.test(deck.cards[oracleId]?.typeLine ?? "")
      ? 0
      : Math.max(0, quantity - (deck.owned?.[oracleId] ?? 0));
  const missingOf = (oracleId: string, quantity: number) =>
    deck.owned ? toBuyOf(oracleId, quantity) : 0;
  const toBuy = [
    ...content.commanders.map((oracleId) => ({ oracleId, quantity: 1 })),
    ...(content.companion
      ? [{ oracleId: content.companion, quantity: 1 }]
      : []),
    ...content.cards,
  ].flatMap(({ oracleId, quantity }) => {
    const card = deck.cards[oracleId];
    const needed = toBuyOf(oracleId, quantity);
    return card && needed > 0
      ? [
          {
            shopName: card.shopName,
            quantity: needed,
            usd: deck.usd[oracleId],
            product: deck.products[oracleId],
            otherVersion: card.chosen && !card.version?.tcgplayerId,
          },
        ]
      : [];
  });
  const missing = toBuy.reduce((sum, card) => sum + card.quantity, 0);
  const opener = useRef<Element>(null);
  const show = (card: CardView, usd = deck.usd[card.oracleId]) => {
    if (!shown) opener.current = document.activeElement;
    setShown({ card, ...(usd !== undefined && { usd }) });
  };
  const close = () => {
    closeSheet(() => setShown(undefined), opener);
  };
  useKeptFocus();
  const covered = useCovered(shown !== undefined);
  const go = (to: Place | "deck") => {
    setShown(undefined);
    setOnDeck(to === "deck");
    if (to !== "deck") setPlace(to);
    window.scrollTo(0, 0);
  };
  /** The version the player picked before adding a card. */
  const versionOf = ({ oracleId, version, chosen }: CardView) =>
    chosen && version ? { printings: { [oracleId]: version.id } } : {};
  const lead = (oracleIds: string[], replace: boolean, added?: CardView) => {
    setCandidate(undefined);
    edit({
      type: "commanders",
      oracleIds,
      replace,
      ...(added && versionOf(added)),
    });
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
  const noteOf = (oracleId: string, quantity: number): ReactNode => {
    const lacking = missingOf(oracleId, quantity);
    return problems.has(oracleId) ? (
      <span className="problem">Has a problem</span>
    ) : lacking > 0 ? (
      quantity > 1 ? (
        `Missing ${lacking} of ${quantity}`
      ) : (
        "Not in your collection"
      )
    ) : null;
  };
  const nameButton = (oracleId: string) => {
    const card = deck.cards[oracleId];
    return (
      <span className="name">
        <button
          type="button"
          className="open"
          disabled={!card}
          onClick={() => card && show(card)}
        >
          {nameOf(oracleId)}
        </button>
        {noteOf(oracleId, 1) && <small>{noteOf(oracleId, 1)}</small>}
      </span>
    );
  };

  /** Lists only offer the usual choice. A card's details have them all. */
  const searchActions = (card: CardView, all: boolean) => {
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
        {card.canLead && (all || content.commanders.length === 0) && (
          <button
            type="button"
            aria-label={`Make ${name} the commander`}
            onClick={() =>
              content.commanders.length === 0
                ? lead([oracleId], false, card)
                : setCandidate(card)
            }
          >
            Commander
          </button>
        )}
        {all && card.canBeCompanion && content.commanders.length > 0 && (
          <button
            type="button"
            aria-label={`Make ${name} the companion`}
            onClick={() =>
              edit({ type: "companion", oracleId, ...versionOf(card) })
            }
          >
            Companion
          </button>
        )}
        {all && !count && (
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
          onClick={() =>
            edit({ type: "change", oracleId, by: 1, ...versionOf(card) })
          }
        >
          {count ? `Add (${count})` : "Add"}
        </button>
      </>
    );
  };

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

  const identity = validation.colorIdentity;
  const accent = accentOf(identity);
  const full = deck.problems !== null;
  const leaders = content.commanders.flatMap((id) => deck.cards[id] ?? []);
  const cost = toBuy.reduce(
    (sum, { usd, quantity }) => sum + (usd ?? 0) * quantity,
    0,
  );
  const onTheme = (theme: typeof content.theme | null) =>
    edit({ type: "theme", theme: theme ?? null });
  const inDeck = shown && quantities.get(shown.card.oracleId);
  const isInDeck =
    shown !== undefined &&
    (inDeck !== undefined ||
      content.commanders.includes(shown.card.oracleId) ||
      content.companion === shown.card.oracleId);
  // A card in the deck looks as it does there, even after undoing.
  const shownCard =
    shown && isInDeck
      ? (deck.cards[shown.card.oracleId] ?? shown.card)
      : shown?.card;
  const places: [Place | "deck", string][] = [
    ["deck", "Deck"],
    ["add", "Add cards"],
    ["guide", full ? "Improve" : "Guide"],
    ["stats", "Stats"],
    ["more", "More"],
  ];

  return (
    <CardPeek>
      <div
        className="editor"
        data-accent={accent}
        data-view={onDeck ? "deck" : "place"}
        data-details={shown !== undefined}
      >
        <header className="bar">
          <Link href="/" aria-label="Decks">
            ←
          </Link>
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
        <section
          className="hero"
          aria-label="Commander and theme"
          inert={covered}
        >
          {leaders[0]?.images[0]?.art && (
            // biome-ignore lint/performance/noImgElement: Scryfall already serves sized images from its own CDN
            <img className="scene" src={leaders[0].images[0].art} alt="" />
          )}
          {leaders.map((card) => (
            <button
              key={card.oracleId}
              type="button"
              className="leader"
              aria-label={`Show ${card.name}`}
              onClick={() => show(card)}
            >
              <CardImage card={card} />
            </button>
          ))}
          <div>
            <h1>{deck.name}</h1>
            {leaders.length > 0 && (
              <p>{leaders.map(({ name }) => name).join(" and ")}</p>
            )}
            <p className="facts">
              {deck.roles && content.commanders.length > 0 && (
                <ThemePicker
                  theme={content.theme}
                  label="Deck theme"
                  onTheme={onTheme}
                />
              )}
              <span>
                <b>${Math.round(cost).toLocaleString("en")}</b> to buy
              </span>
              <span>
                <b>{deck.mana.lands}</b> lands
              </span>
            </p>
          </div>
        </section>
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
              onClick={() => lead([candidate.oracleId], true, candidate)}
            >
              Replace
            </button>
            {content.commanders.length === 1 && (
              <button
                type="button"
                onClick={() =>
                  lead(
                    [...content.commanders, candidate.oracleId],
                    false,
                    candidate,
                  )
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
          <section className="deck" aria-label="Deck" inert={covered}>
            {(content.commanders.length !== 1 || colorChoosers.length > 0) && (
              <>
                <h2>
                  {content.commanders.length > 1 ? "Commanders" : "Commander"}
                </h2>
                {content.commanders.length === 0 && (
                  <p className="note">
                    None yet. Find one under “Add cards” and press “Commander”.
                  </p>
                )}
                <ul className="cards">
                  {content.commanders.map((id) => (
                    <li key={id}>
                      {nameButton(id)}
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
                                content.commanders.filter(
                                  (other) => other !== id,
                                ),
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
              </>
            )}

            {content.companion && (
              <>
                <h2>Companion</h2>
                <ul className="cards">
                  <li>
                    {nameButton(content.companion)}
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
                  {toFix.length} {toFix.length === 1 ? "thing" : "things"} to
                  fix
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
            <h2 className="hidden">Cards</h2>
            <DeckTable
              deck={deck}
              nameOf={nameOf}
              noteOf={noteOf}
              onOpen={show}
            />
            <BuyCards
              cards={toBuy}
              hasCollection={deck.owned !== null}
              pricesFrom={deck.pricesFrom}
            />
          </section>
          <div className="panel">
            <nav className="places" aria-label="Deck tools">
              {places.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-place={id}
                  aria-current={
                    (id === "deck" ? onDeck : place === id) ? "page" : undefined
                  }
                  onClick={() => go(id)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d={ICONS[id]} />
                  </svg>
                  {label}
                </button>
              ))}
            </nav>
            <div className="place" inert={covered}>
              {/* Search keeps its filters and results while another place is open. */}
              <div hidden={place !== "add"}>
                <CardSearch
                  identity={identity.join("") || "C"}
                  hasCommander={content.commanders.length > 0}
                  hasCollection={deck.owned !== null}
                  onShow={(card: FoundCard) =>
                    show(card, card.usd ?? undefined)
                  }
                  actions={(card) => searchActions(card, false)}
                />
              </div>
              {place === "guide" &&
                (content.commanders.length === 0 ? (
                  <p>Choose a commander first. Then the guide can help.</p>
                ) : deck.problems ? (
                  <>
                    <ProblemList problems={deck.problems} nameOf={nameOf} />
                    {deck.roles && (
                      <Packages
                        deckId={deck.id}
                        revision={deck.revision}
                        saving={saving > 0}
                        cards={deck.cards}
                        onShow={show}
                        onEdit={edit}
                      />
                    )}
                    <WeakCards
                      deckId={deck.id}
                      revision={deck.revision}
                      saving={saving > 0}
                      hasTheme={content.theme !== undefined}
                      cards={deck.cards}
                      onShow={show}
                      onSwap={(oracleId, next) =>
                        edit({ type: "swap", oracleId, for: next.oracleId })
                      }
                    />
                  </>
                ) : deck.roles ? (
                  <Guide
                    deckId={deck.id}
                    revision={deck.revision}
                    saving={saving > 0}
                    theme={content.theme}
                    onTheme={onTheme}
                    onShow={show}
                    onAdd={(oracleId, reasons) =>
                      edit({ type: "change", oracleId, by: 1, reasons })
                    }
                    onReject={(oracleId) => edit({ type: "exclude", oracleId })}
                    onFinish={() => edit({ type: "build" })}
                  />
                ) : (
                  <p>
                    The guide needs card tags, which have not been downloaded
                    yet.
                  </p>
                ))}
              {place === "guide" && content.commanders.length > 0 && (
                <Combos
                  deckId={deck.id}
                  revision={deck.revision}
                  saving={saving > 0}
                  full={deck.problems !== null}
                  onShow={show}
                  onEdit={edit}
                />
              )}
              {place === "stats" &&
                (size === 0 ? (
                  <p>Add some cards to see how they work together.</p>
                ) : (
                  <>
                    <ManaReport mana={deck.mana} nameOf={nameOf} />
                    {deck.roles && (
                      <RoleReport
                        analysis={deck.roles}
                        theme={content.theme}
                        lands={deck.mana.lands}
                        nameOf={nameOf}
                      />
                    )}
                  </>
                ))}
              {place === "more" && (
                <>
                  <h2>More</h2>
                  <BuildLimitsForm
                    limits={deck.limits}
                    saving={saving > 0}
                    check={deck.buildCheck}
                    pricesFrom={deck.pricesFrom}
                    onChange={(limits) => edit({ type: "limits", limits })}
                    onBuild={() => edit({ type: "build" })}
                  />
                  {excluded.length > 0 && (
                    <details open>
                      <summary>Excluded cards</summary>
                      <ul className="cards">
                        {excluded.map(({ oracleId }) => (
                          <li key={oracleId}>
                            {nameButton(oracleId)}
                            <span className="actions">
                              <button
                                type="button"
                                aria-label={`Allow ${nameOf(oracleId)} again`}
                                onClick={() =>
                                  edit({ type: "unlock", oracleId })
                                }
                              >
                                Allow again
                              </button>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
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
                </>
              )}
            </div>
          </div>
          {shown && shownCard && (
            <CardDetails
              card={shownCard}
              price={priceText(
                isInDeck ? deck.usd[shownCard.oracleId] : shown.usd,
              )}
              onVersion={(version) =>
                isInDeck
                  ? edit({
                      type: "version",
                      oracleId: shownCard.oracleId,
                      printingId: version.version.id,
                    })
                  : setShown({
                      card: inVersion(shownCard, version),
                      usd: version.usd,
                    })
              }
              {...(isInDeck && {
                onResetVersion: () =>
                  edit({
                    type: "version",
                    oracleId: shownCard.oracleId,
                    printingId: null,
                  }),
              })}
              reasons={deck.reasons[shownCard.oracleId]}
              onClose={close}
            >
              <div className="actions">
                {inDeck ? (
                  <>
                    {lockButton(shownCard.oracleId, inDeck)}
                    <button
                      type="button"
                      aria-label={`Remove one ${shownCard.name}`}
                      onClick={() =>
                        edit({
                          type: "change",
                          oracleId: shownCard.oracleId,
                          by: -1,
                        })
                      }
                    >
                      Remove{inDeck > 1 && " one"}
                    </button>
                    <button
                      type="button"
                      aria-label={`Add one ${shownCard.name}`}
                      onClick={() =>
                        edit({
                          type: "change",
                          oracleId: shownCard.oracleId,
                          by: 1,
                        })
                      }
                    >
                      Add one
                    </button>
                    <span className="count">{inDeck} in deck</span>
                  </>
                ) : (
                  searchActions(shownCard, true)
                )}
              </div>
              {inDeck && !/^Basic .*\bLand\b/.test(shownCard.typeLine) && (
                <Swaps
                  key={`${shownCard.oracleId} ${deck.revision}`}
                  deckId={deck.id}
                  card={shownCard}
                  onSwap={(next) => {
                    edit({
                      type: "swap",
                      oracleId: shownCard.oracleId,
                      for: next.oracleId,
                    });
                    setShown({ card: next });
                  }}
                />
              )}
            </CardDetails>
          )}
        </main>
      </div>
    </CardPeek>
  );
}
