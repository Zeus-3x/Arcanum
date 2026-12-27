import type { ThemeId } from "../analysis/themes.ts";

export type Color = "W" | "U" | "B" | "R" | "G";

/** The catalog fields the rules need. Database card rows fit this shape. */
export interface RulesCard {
  oracleId: string;
  name: string;
  layout: string;
  manaValue: number;
  colorIdentity: readonly string[];
  keywords: readonly string[];
  legalities: Readonly<Record<string, string>>;
  /** When the card was or will be first released, such as "2026-01-31". */
  releasedAt?: string | null | undefined;
  faces: readonly {
    typeLine: string;
    manaCost: string;
    oracleText: string;
    power?: string | undefined;
  }[];
}

export interface CommanderDeck {
  /** One card, or two that can be paired. Not repeated in `cards`. */
  commanders: readonly string[];
  /** The rest of the deck, by Oracle ID. */
  cards: readonly { oracleId: string; quantity: number }[];
  /** Starts outside the game, so it is not part of the deck. */
  companion?: string | undefined;
  /** Colors picked for commanders such as Clara Oswald, by Oracle ID. */
  chosenColors?: Readonly<Record<string, Color>> | undefined;
  /** Scryfall IDs of the versions the player picked, by Oracle ID. They change pictures and prices, never the rules. */
  printings?: Readonly<Record<string, string>> | undefined;
  /** The plan the player picked. It changes advice, never the rules. */
  theme?: ThemeId | undefined;
}

export type IssueCode =
  | "unknown_card"
  | "invalid_quantity"
  | "no_commander"
  | "too_many_commanders"
  | "ineligible_commander"
  | "invalid_commander_pair"
  | "missing_color_choice"
  | "wrong_deck_size"
  | "too_many_copies"
  | "banned_card"
  | "not_legal_card"
  | "not_released"
  | "outside_color_identity"
  | "too_many_extra_colors"
  | "not_a_companion"
  | "banned_companion"
  | "companion_in_deck"
  | "companion_condition"
  | "companion_condition_unchecked"
  | "unsupported_rule";

export interface Issue {
  code: IssueCode;
  /**
   * `error` breaks a rule. `unverified` means we cannot tell, so a person must check. `warning` is
   * worth knowing but does not affect legality.
   */
  severity: "error" | "unverified" | "warning";
  message: string;
  /** Oracle IDs of the cards involved. */
  cards: string[];
}

export interface ValidationResult {
  /** `legal` only when every rule was checked and passed. */
  status: "legal" | "illegal" | "unverified";
  issues: Issue[];
  colorIdentity: Color[];
}
