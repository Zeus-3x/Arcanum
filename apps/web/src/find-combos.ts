import { barsTwoCardCombos, type ComboCards, sortCombos } from "@arcanum/core";
import {
  type Combo,
  cheapestUsd,
  combosNear,
  type Database,
  findCombos,
  hasCombos,
  loadDeck,
  ownedCounts,
} from "@arcanum/db";
import type { CardView } from "./card-view.ts";
import { viewCards } from "./find-swaps.ts";

/** Longer lists say little more, as they are mostly variations. */
const MOST_COMPLETE = 10;
const MOST_ALMOST = 6;

export type ComboView = Omit<Combo, "cards" | "commanders" | "identity"> & {
  cards: CardView[];
};
export type CombosView =
  | {
      complete: ComboView[];
      /** How many the deck has, shown or not. */
      total: number;
      /** Cards that would complete a combo, with the simplest one. */
      almost: {
        card: CardView;
        owned: boolean;
        usd: number | null;
        combo: ComboView;
        /** How many more it would complete. */
        others: number;
      }[];
      /** The chosen bracket, if it leaves out two-card combos. */
      barredIn: number | null;
    }
  | { message: string };

/** The combos in a deck, and the cards that would add one. */
export async function findDeckCombos(
  db: Database,
  ownerId: string,
  deckId: string,
): Promise<CombosView> {
  const deck = await loadDeck(db, ownerId, deckId);
  if (!(await hasCombos(db)))
    return { message: "Combos have not been downloaded yet." };
  const { commanders, cards } = deck.content;
  const have = new Set([...commanders, ...cards.map((c) => c.oracleId)]);
  const { bracket } = deck.limits;
  const { complete, almost } = sortCombos(
    await combosNear(db, have, commanders, deck.validation.colorIdentity),
    have,
    {
      without: new Set(
        deck.constraints
          .filter(({ kind }) => kind === "exclude")
          .map(({ oracleId }) => oracleId),
      ),
      bracket,
    },
  );
  const shown = complete.slice(0, MOST_COMPLETE);
  const parts = almost.slice(0, MOST_ALMOST).flatMap(({ oracleId, combos }) => {
    const [first, ...others] = combos;
    return first ? [{ oracleId, first, others: others.length }] : [];
  });
  const all = [...shown, ...parts.map(({ first }) => first)];
  const missing = parts.map(({ oracleId }) => oracleId);
  const [details, views, usd, owned] = await Promise.all([
    findCombos(
      db,
      all.map(({ id }) => id),
    ),
    viewCards(
      db,
      all.flatMap(({ cards }) => cards.map((oracleId) => ({ oracleId }))),
    ),
    cheapestUsd(db, missing),
    ownedCounts(db, ownerId, missing),
  ]);
  const viewCombo = ({ id, cards }: ComboCards): ComboView[] => {
    const combo = details.get(id);
    const list = cards.flatMap((oracleId) => views.get(oracleId) ?? []);
    // A card may be missing from our catalog. Without it, the combo makes no sense.
    if (!combo || list.length < cards.length) return [];
    const { needs, results, mana, prerequisites, steps } = combo;
    return [
      {
        id,
        cards: list,
        needs,
        results: results.map(spellOut),
        mana,
        prerequisites,
        steps,
      },
    ];
  };
  return {
    complete: shown.flatMap(viewCombo),
    total: complete.length,
    almost: parts.flatMap(({ oracleId, first, others }) => {
      const card = views.get(oracleId);
      const [combo] = viewCombo(first);
      return card && combo
        ? [
            {
              card,
              owned: (owned.get(oracleId) ?? 0) > 0,
              usd: usd.get(oracleId) ?? null,
              combo,
              others,
            },
          ]
        : [];
    }),
    barredIn:
      bracket !== undefined && barsTwoCardCombos(bracket) ? bracket : null,
  };
}

/** Their short names for abilities that trigger when something enters or leaves the battlefield. */
const spellOut = (result: string) =>
  result
    .replace(/\bETB\b/, "enter triggers")
    .replace(/\bLTB\b/, "leave triggers");
