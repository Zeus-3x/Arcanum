import raw from "../../../../research/config/commander.json" with {
  type: "json",
};

export const DECK_SIZE = raw.deck.exact_size_including_commanders;
export const MAX_COMMANDERS = raw.deck.max_commanders;

/** Null means any number. */
export const COPY_LIMITS: ReadonlyMap<string, number | null> = new Map(
  raw.copy_limit_exceptions.map((card) => [card.oracle_id, card.max_copies]),
);
export const CHOSEN_COLOR_COMMANDERS: ReadonlySet<string> = new Set(
  raw.chosen_color_commanders.map((card) => card.oracle_id),
);
export const BANNED_COMPANIONS: ReadonlySet<string> = new Set(
  raw.banned_as_companion_only.map((card) => card.oracle_id),
);
/** Companions whose condition we check, by Oracle ID. */
export const COMPANIONS: ReadonlyMap<
  string,
  { rule: string; condition: string }
> = new Map(raw.companions.map((card) => [card.oracle_id, card]));
/** Rulebreaker text we have implemented, by Oracle ID. */
export const RULEBREAKER_TEXTS: ReadonlyMap<string, string> = new Map(
  raw.rulebreaker_commanders.map((card) => [card.oracle_id, card.text]),
);
/** Official guidance on how strong decks are. It is separate from legality. */
export const BRACKETS = raw.brackets.levels;
/** The category of each Game Changer, by Oracle ID. */
export const GAME_CHANGERS: ReadonlyMap<string, string> = new Map(
  raw.game_changers.map((card) => [card.oracle_id, card.category]),
);
