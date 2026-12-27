import {
  analyzeMana,
  analyzeRoles,
  type BuildCheck,
  type BuildLimits,
  type BuildReason,
  type CommanderDeck,
  type Conflict,
  checkBuildRequest,
  findProblems,
  type ManaAnalysis,
  type Problem,
  type RoleAnalysis,
  type ValidationResult,
} from "@arcanum/core";
import {
  catalogDate,
  cheapestUsd,
  type Database,
  type Deck,
  findCardTags,
  hasCardTags,
  listVersions,
  newestPrintings,
  ownedCounts,
  ownsAnything,
  tcgplayerProducts,
  twoCardCombos,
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
  limits: BuildLimits;
  /** Whether the commander, locks and limits could fit in one deck. */
  buildCheck: BuildCheck;
  /** Why the deck builder added a card, by Oracle ID. */
  reasons: Record<string, BuildReason[]>;
  /** The cheapest known price of each card in US dollars, in the version the player picked if any, by Oracle ID. Unknown ones are missing. */
  usd: Record<string, number>;
  /** TCGplayer's number for the version to buy, by Oracle ID. Missing if they do not sell the card. */
  products: Record<string, number>;
  /** When the prices are from. */
  pricesFrom: string | null;
  mana: ManaAnalysis;
  /** The main things to look at. Null until the deck is full. */
  problems: Problem[] | null;
  /** Null until card tags have been downloaded. */
  roles: RoleAnalysis | null;
  /** By Oracle ID. A card that has left the catalog is missing. */
  cards: Record<string, CardView>;
  /** Copies owned, by Oracle ID. Null if the player has not imported a collection. */
  owned: Record<string, number> | null;
  history: { number: number; summary: string; createdAt: string }[];
}

export async function deckView(
  db: Database,
  ownerId: string,
  deck: Deck,
): Promise<DeckView> {
  const cards = [...deck.cards.values()];
  const [
    printings,
    versions,
    owned,
    hasCollection,
    tags,
    hasTags,
    usd,
    products,
    priceDate,
    pairs,
  ] = await Promise.all([
    newestPrintings(db, cards),
    listVersions(db, ownerId, deck.id),
    ownedCounts(db, ownerId, [...deck.cards.keys()]),
    ownsAnything(db, ownerId),
    findCardTags(db, deck.cards.keys()),
    hasCardTags(db),
    cheapestUsd(db, deck.cards.keys(), deck.printings.values()),
    tcgplayerProducts(db, deck.cards.keys(), deck.printings.values()),
    catalogDate(db),
    twoCardCombos(db, deck.cards.keys()),
  ]);
  const mana = analyzeMana(
    deck.content,
    deck.cards,
    deck.validation.colorIdentity,
  );
  const roles = hasTags
    ? analyzeRoles(deck.content, deck.cards, tags, deck.limits.bracket)
    : null;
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
    limits: deck.limits,
    reasons: Object.fromEntries(deck.reasons),
    buildCheck: checkBuildRequest(
      deck.content,
      deck.constraints,
      deck.limits,
      deck.cards,
      { usd, owned: hasCollection ? owned : null },
    ),
    usd: Object.fromEntries(usd),
    products: Object.fromEntries(products),
    pricesFrom:
      priceDate?.toLocaleDateString("en", { dateStyle: "medium" }) ?? null,
    mana,
    problems: findProblems(
      deck.content,
      deck.cards,
      mana,
      roles ? { tagsOf: tags, roles } : undefined,
      { pairs, bracket: deck.limits.bracket },
    ),
    cards: Object.fromEntries(
      cards.map((card) => [
        card.oracleId,
        cardView(
          card,
          deck.printings.get(card.oracleId) ?? printings.get(card.oracleId),
          deck.printings.has(card.oracleId),
        ),
      ]),
    ),
    roles,
    owned: hasCollection ? Object.fromEntries(owned) : null,
    history: versions.map(({ number, summary, createdAt }) => ({
      number,
      summary,
      createdAt: createdAt.toISOString(),
    })),
  };
}
