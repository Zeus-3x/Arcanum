import { type ReactNode, useEffect, useState } from "react";
import type { CardView } from "../card-view.ts";
import type { DeckView } from "../deck-view.ts";
import { GROUPS, groupOf } from "../group-cards.ts";
import { CardArt, CardImage } from "./card-image.tsx";
import { usePeek } from "./card-peek.tsx";
import { priceText } from "./card-text.tsx";
import { Mana } from "./mana.tsx";

const HIGHEST = 7;

/** The main deck, as piles of cards or a list, grouped by type or cost. */
export function DeckTable({
  deck,
  nameOf,
  noteOf,
  onOpen,
}: {
  deck: DeckView;
  nameOf: (oracleId: string) => string;
  /** Anything to say about a card, such as a problem. */
  noteOf: (oracleId: string, quantity: number) => ReactNode;
  onOpen: (card: CardView) => void;
}) {
  const [by, setBy] = useState<"type" | "cost">("type");
  const [look, setLook] = useState<"list" | "cards">("list");
  const [onlyLocked, setOnlyLocked] = useState(false);
  const peek = usePeek();
  // Piles need room to read the names, which phones lack.
  useEffect(() => {
    if (window.matchMedia("(min-width: 900px)").matches) setLook("cards");
  }, []);

  const locked = new Set(
    deck.constraints
      .filter(({ kind }) => kind === "require")
      .map(({ oracleId }) => oracleId),
  );
  const typeOf = (id: string) => groupOf(deck.cards[id]?.typeLine ?? "");
  const manaValueOf = (id: string) => deck.cards[id]?.manaValue ?? 0;
  const costOf = (id: string) =>
    typeOf(id) === "Lands"
      ? "Lands"
      : manaValueOf(id) >= HIGHEST
        ? `${HIGHEST} or more mana`
        : `${Math.floor(manaValueOf(id))} mana`;
  const [names, groupFor] =
    by === "type"
      ? [GROUPS, typeOf]
      : [
          [
            ...Array.from({ length: HIGHEST }, (_, n) => `${n} mana`),
            `${HIGHEST} or more mana`,
            "Lands",
          ],
          costOf,
        ];
  const groups = names
    .map((name) => ({
      name,
      cards: deck.content.cards
        .filter(
          ({ oracleId }) =>
            groupFor(oracleId) === name &&
            (!onlyLocked || locked.has(oracleId)),
        )
        .sort(
          (a, b) =>
            manaValueOf(a.oracleId) - manaValueOf(b.oracleId) ||
            nameOf(a.oracleId).localeCompare(nameOf(b.oracleId)),
        ),
    }))
    .filter(({ cards }) => cards.length > 0);

  const choice = <T extends string>(
    label: string,
    options: [T, string][],
    value: T,
    choose: (value: T) => void,
  ) => (
    <fieldset className="choice">
      <legend className="hidden">{label}</legend>
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => choose(id)}
        >
          {text}
        </button>
      ))}
    </fieldset>
  );
  const openButton = (oracleId: string) => {
    const card = deck.cards[oracleId];
    return (
      <button
        type="button"
        className="open"
        disabled={!card}
        onClick={() => card && onOpen(card)}
      >
        {nameOf(oracleId)}
      </button>
    );
  };

  if (deck.content.cards.length === 0)
    return (
      <p className="empty">
        No cards yet. Add some, or let the guide suggest them.
      </p>
    );
  return (
    <>
      <div className="tools">
        {choice(
          "Group by",
          [
            ["type", "Type"],
            ["cost", "Cost"],
          ],
          by,
          setBy,
        )}
        {choice(
          "Show as",
          [
            ["list", "List"],
            ["cards", "Cards"],
          ],
          look,
          setLook,
        )}
        {(locked.size > 0 || onlyLocked) && (
          <button
            type="button"
            className="chip"
            aria-pressed={onlyLocked}
            onClick={() => setOnlyLocked(!onlyLocked)}
          >
            Only locked
          </button>
        )}
      </div>
      <div className={look === "cards" ? "piles" : "rows"}>
        {groups.map(({ name, cards }) => (
          <section key={name}>
            <h3>
              {name}{" "}
              <small>
                {cards.reduce((sum, card) => sum + card.quantity, 0)}
              </small>
            </h3>
            <ul>
              {cards.map(({ oracleId, quantity }) => {
                const card = deck.cards[oracleId];
                const note = noteOf(oracleId, quantity);
                return (
                  <li key={oracleId} {...peek(card)}>
                    {look === "cards" ? (
                      <>
                        {card && <CardImage card={card} />}
                        {openButton(oracleId)}
                        {(quantity > 1 || locked.has(oracleId)) && (
                          <span className="badge">
                            {locked.has(oracleId) && "Locked "}
                            {quantity > 1 && `×${quantity}`}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <CardArt card={card} />
                        <span className="count">{quantity}</span>
                        <span className="name">
                          {openButton(oracleId)}
                          <small>
                            {locked.has(oracleId) && "Locked · "}
                            {priceText(deck.usd[oracleId])}
                            {note && <> · {note}</>}
                          </small>
                        </span>
                        <Mana cost={card?.faces[0]?.manaCost ?? ""} />
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {groups.length === 0 && <p>No locked cards.</p>}
      </div>
    </>
  );
}
