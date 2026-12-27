import { BRACKETS } from "../commander/config.ts";

/** What matters to find a combo in a deck. */
export interface ComboCards {
  id: string;
  /** Oracle IDs. */
  cards: string[];
  /** Anything else it takes that many cards can be, such as "Haste Enabler". */
  needs: string[];
}

export interface ComboPart {
  /** The card that the deck lacks. */
  oracleId: string;
  /** The combos it would complete, the simplest first. */
  combos: ComboCards[];
}

/** Whether a deck of this bracket should have no two-card combos on purpose. */
export const barsTwoCardCombos = (bracket: number | undefined) =>
  BRACKETS.some(
    ({ number, allows_intentional_two_card_combos }) =>
      number === bracket && !allows_intentional_two_card_combos,
  );

const parts = ({ cards, needs }: ComboCards) => cards.length + needs.length;
const simplestFirst = (a: ComboCards, b: ComboCards) =>
  parts(a) - parts(b) || (a.id < b.id ? -1 : 1);

/** Leaves out combos that are a simpler one with more cards. */
function simplest(list: readonly ComboCards[]): ComboCards[] {
  const kept: ComboCards[] = [];
  for (const combo of [...list].sort(simplestFirst))
    if (
      !kept.some(
        ({ cards, needs }) =>
          cards.every((id) => combo.cards.includes(id)) &&
          needs.every((need) => combo.needs.includes(need)),
      )
    )
      kept.push(combo);
  return kept;
}

/**
 * Sorts out which combos a deck has and which cards would give it one more. `have` are all its cards, the
 * commanders included, and `without` are cards not to suggest.
 */
export function sortCombos(
  found: readonly ComboCards[],
  have: ReadonlySet<string>,
  {
    without = new Set(),
    bracket,
  }: { without?: ReadonlySet<string>; bracket?: number | undefined } = {},
): { complete: ComboCards[]; almost: ComboPart[] } {
  const complete = simplest(
    found.filter(({ cards }) => cards.every((id) => have.has(id))),
  );
  const byMissing = new Map<string, ComboCards[]>();
  for (const combo of found) {
    const [missing, ...others] = combo.cards.filter((id) => !have.has(id));
    if (!missing || others.length > 0 || without.has(missing)) continue;
    // What else it needs is too vague to promise that one card is enough.
    if (combo.needs.length > 0) continue;
    byMissing.set(missing, [...(byMissing.get(missing) ?? []), combo]);
  }
  const barred = barsTwoCardCombos(bracket);
  const almost = [...byMissing]
    // A card that also makes a two-card combo is no good for a bracket without those.
    .filter(
      ([, combos]) => !barred || combos.every(({ cards }) => cards.length > 2),
    )
    .map(([oracleId, combos]) => ({
      oracleId,
      combos: simplest(
        combos.filter(
          ({ cards }) =>
            !complete.some((own) =>
              own.cards.every((id) => cards.includes(id)),
            ),
        ),
      ),
    }))
    .filter(({ combos }) => combos.length > 0)
    .sort(
      (a, b) =>
        (a.combos[0]?.cards.length ?? 0) - (b.combos[0]?.cards.length ?? 0) ||
        b.combos.length - a.combos.length ||
        (a.oracleId < b.oracleId ? -1 : 1),
    );
  return { complete, almost };
}
