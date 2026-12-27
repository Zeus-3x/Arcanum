import type { CommanderDeck, Conflict, ValidationResult } from "@arcanum/core";
import {
  type Database,
  type Deck,
  listVersions,
  newestPrintings,
} from "@arcanum/db";
import { type CardView, cardView } from "./card-view.ts";

/** A deck as sent to the browser. */
export interface DeckView {
  id: string;
  name: string;
  revision: number;
  version: number;
  canUndo: boolean;
  content: CommanderDeck;
  constraints: {
    oracleId: string;
    kind: "require" | "exclude" | "prefer";
    quantity: number;
  }[];
  validation: ValidationResult;
  lockConflicts: Conflict[];
  /** By Oracle ID. A card that has left the catalog is missing. */
  cards: Record<string, CardView>;
  history: { number: number; summary: string; createdAt: string }[];
}

export async function deckView(
  db: Database,
  ownerId: string,
  deck: Deck,
): Promise<DeckView> {
  const cards = [...deck.cards.values()];
  const [printings, versions] = await Promise.all([
    newestPrintings(db, cards),
    listVersions(db, ownerId, deck.id),
  ]);
  return {
    id: deck.id,
    name: deck.name,
    revision: deck.revision,
    version: deck.version,
    canUndo: deck.parentVersion !== null,
    content: deck.content,
    constraints: deck.constraints.map(({ oracleId, kind, quantity }) => ({
      oracleId,
      kind,
      quantity,
    })),
    validation: deck.validation,
    lockConflicts: deck.lockConflicts,
    cards: Object.fromEntries(
      cards.map((card) => [
        card.oracleId,
        cardView(card, printings.get(card.oracleId)),
      ]),
    ),
    history: versions.map(({ number, summary, createdAt }) => ({
      number,
      summary,
      createdAt: createdAt.toISOString(),
    })),
  };
}
