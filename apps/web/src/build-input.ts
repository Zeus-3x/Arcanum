import type { BuildInput } from "@arcanum/core";
import {
  cheapestUsd,
  combosToPlan,
  type Database,
  type Deck,
  findCardTags,
  hasCardTags,
  ownedCounts,
  ownsAnything,
  twoCardCombos,
} from "@arcanum/db";
import { candidatesIn } from "./candidates.ts";

/** Everything the deck builder needs to know. Throws a RangeError if it cannot work yet. */
export async function buildInput(
  db: Database,
  ownerId: string,
  deck: Deck,
): Promise<BuildInput> {
  if (!(await hasCardTags(db)))
    throw new RangeError(
      "Building needs card tags, which have not been downloaded yet.",
    );
  const candidates = await candidatesIn(db, deck.validation.colorIdentity);
  const ids = [
    ...new Set([
      ...deck.cards.keys(),
      ...candidates.map(({ card }) => card.oracleId),
    ]),
  ];
  const [usd, hasCollection, owned, tagsOf, pairs, combos] = await Promise.all([
    cheapestUsd(db, ids, deck.printings.values()),
    ownsAnything(db, ownerId),
    ownedCounts(db, ownerId, ids),
    findCardTags(db, deck.cards.keys()),
    twoCardCombos(db),
    combosToPlan(db, deck.content.commanders, deck.validation.colorIdentity),
  ]);
  return {
    deck: deck.content,
    constraints: deck.constraints,
    limits: deck.limits,
    cards: deck.cards,
    tagsOf,
    candidates,
    supply: { usd, owned: hasCollection ? owned : null },
    twoCardCombos: pairs,
    combos,
  };
}
