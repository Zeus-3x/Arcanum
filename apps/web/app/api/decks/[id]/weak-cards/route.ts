import { deckJson } from "../../../../../src/deck-api.ts";
import { findWeak } from "../../../../../src/find-swaps.ts";

export const GET = (
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) => deckJson(params, findWeak);
