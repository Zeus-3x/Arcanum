import { deckJson } from "../../../../../src/deck-api.ts";
import { findDeckCombos } from "../../../../../src/find-combos.ts";

export const GET = (
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) => deckJson(params, findDeckCombos);
