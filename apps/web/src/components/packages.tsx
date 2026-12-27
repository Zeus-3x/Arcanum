import { useState } from "react";
import type { CardView } from "../card-view.ts";
import type { DeckEdit } from "../edit-deck.ts";
import {
  comparePackage,
  explainOption,
  explainPackage,
  explainWeakness,
} from "../explain-reason.ts";
import type { PackagesView, PackageView } from "../find-swaps.ts";
import { CardImage } from "./card-image.tsx";
import { usePeek } from "./card-peek.tsx";
import { priceText } from "./card-text.tsx";
import { useAdvice } from "./use-advice.ts";

/** Several changes at once for each thing the deck lacks, with the numbers before and after. */
export function Packages({
  deckId,
  revision,
  saving,
  cards,
  onShow,
  onEdit,
}: {
  deckId: string;
  revision: number;
  saving: boolean;
  cards: Record<string, CardView>;
  onShow: (card: CardView, usd?: number) => void;
  onEdit: (edit: DeckEdit) => void;
}) {
  const [open, setOpen] = useState(false);
  const found = useAdvice<PackagesView>(
    `/api/decks/${deckId}/packages`,
    revision,
    open,
  );
  const list = found && "packages" in found ? found.packages : [];
  return (
    <section className="problems" aria-label="Bigger improvements">
      <h2>Bigger improvements</h2>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide the improvements" : "Plan improvements"}
      </button>
      <div role="status">
        {open && !found && <p className="note">Looking…</p>}
        {found && "message" in found && <p>{found.message}</p>}
        {found && "packages" in found && (
          <p className="note">
            {list.length === 0
              ? "No goal is far off, so there is nothing big to change. Single swaps may still help."
              : "Each one is a set of changes that work together. Nothing changes until you accept it, and Undo takes it all back."}
          </p>
        )}
      </div>
      {list.map((each, index) => (
        <PackageCard
          key={explainPackage(each.aim).title}
          change={each}
          first={index === 0}
          saving={saving}
          cards={cards}
          onShow={onShow}
          onEdit={onEdit}
        />
      ))}
    </section>
  );
}

function PackageCard({
  change,
  first,
  saving,
  cards,
  onShow,
  onEdit,
}: {
  change: PackageView;
  /** The most important one starts open. */
  first: boolean;
  saving: boolean;
  cards: Record<string, CardView>;
  onShow: (card: CardView, usd?: number) => void;
  onEdit: (edit: DeckEdit) => void;
}) {
  const { aim, cuts, adds, solves, causes } = change;
  const { title, why } = explainPackage(aim);
  const total = cuts.reduce((sum, { quantity }) => sum + quantity, 0);
  const usd = adds.reduce(
    (sum, add) => sum + (add.owned ? 0 : (add.usd ?? 0) * add.quantity),
    0,
  );
  const act = (edit: DeckEdit) => ({
    type: "button" as const,
    "aria-disabled": saving,
    onClick: () => {
      if (!saving) onEdit(edit);
    },
  });
  return (
    <details className="package" open={first}>
      <summary>
        <h3>{title}</h3>
        <small>
          {total} changes
          {usd > 0 && `, about $${usd.toFixed(2)} to buy`}
        </small>
      </summary>
      <p>{why}</p>
      <div className="sides">
        <div>
          <h4>Out</h4>
          <ul>
            {cuts.map(({ oracleId, quantity, reasons }) => {
              const card = cards[oracleId];
              return (
                card && (
                  <Item
                    key={oracleId}
                    card={card}
                    quantity={quantity}
                    onOpen={() => onShow(card)}
                    text={
                      reasons.length > 0
                        ? reasons.map(explainWeakness).join(" ")
                        : aim.kind === "fewer_lands"
                          ? "You have plenty of these."
                          : "Nothing is wrong with it, but the deck can miss it most easily."
                    }
                  >
                    {aim.kind !== "fewer_lands" && (
                      <button
                        {...act({ type: "lock", oracleId, quantity: 1 })}
                        aria-label={`Keep ${card.name}`}
                      >
                        Keep
                      </button>
                    )}
                  </Item>
                )
              );
            })}
          </ul>
        </div>
        <div>
          <h4>In</h4>
          <ul>
            {adds.map(({ card, quantity, reasons, owned, usd }) => {
              const basic = reasons.some(({ kind }) => kind === "basic_land");
              return (
                <Item
                  key={card.oracleId}
                  card={card}
                  quantity={quantity}
                  onOpen={() => onShow(card, usd ?? undefined)}
                  text={
                    basic
                      ? "The color your lands make too little of."
                      : `${owned ? "" : `${priceText(usd)}. `}${explainOption(
                          reasons,
                          aim.kind === "goal" ? aim.goal : "",
                        )}`
                  }
                >
                  {!basic && (
                    <button
                      {...act({ type: "exclude", oracleId: card.oracleId })}
                      aria-label={`Not this: ${card.name}`}
                    >
                      Not this
                    </button>
                  )}
                </Item>
              );
            })}
          </ul>
        </div>
      </div>
      <table>
        <caption>Before and after</caption>
        <thead>
          <tr>
            <th scope="col">What changes</th>
            <th scope="col">Now</th>
            <th scope="col">After</th>
            <th scope="col">Aim for</th>
          </tr>
        </thead>
        <tbody>
          {comparePackage(change).map(({ name, from, to, aim: goal }) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{from}</td>
              <td>{to}</td>
              <td>{goal ?? "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {solves.map((problem) => (
        <p key={problem}>
          <b>Fixes:</b> {problem}
        </p>
      ))}
      {causes.map((problem) => (
        <p key={problem}>
          <b>New problem:</b> {problem}
        </p>
      ))}
      <button
        {...act({
          type: "package",
          cuts: cuts.map(({ oracleId, quantity }) => ({ oracleId, quantity })),
          adds: adds.map(({ card, quantity, reasons }) => ({
            oracleId: card.oracleId,
            quantity,
            reasons,
          })),
        })}
        className="primary"
        aria-label={`Make these ${total} changes: ${title}`}
      >
        Make these {total} changes
      </button>
    </details>
  );
}

function Item({
  card,
  quantity,
  text,
  onOpen,
  children,
}: {
  card: CardView;
  quantity: number;
  text: string;
  onOpen: () => void;
  children: React.ReactNode;
}) {
  const peek = usePeek();
  return (
    <li>
      <span {...peek(card)}>
        <CardImage card={card} />
      </span>
      <div>
        <button type="button" className="open" onClick={onOpen}>
          {quantity > 1 && `${quantity} `}
          {card.name}
        </button>
        <p className="type">{text}</p>
        {children}
      </div>
    </li>
  );
}
