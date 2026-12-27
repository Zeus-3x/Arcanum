import type { Conflict, Resolution } from "@arcanum/core";

const HINTS: Record<Resolution, string> = {
  remove_constraint: "unlock it",
  reduce_quantity: "lock fewer copies",
  change_commander: "change the commander",
  choose_color: "choose a color",
  remove_from_deck: "remove it from the deck",
  confirm_commander_change: "confirm the change",
  change_companion: "change the companion",
  allow_card: "allow it again",
  allow_unowned: "allow cards you do not own",
  import_collection: "import your collection",
  raise_budget: "raise the budget",
  remove_budget: "remove the budget",
  raise_bracket: "choose a higher bracket",
};

/** A conflict and the ways out of it, as sentences. */
export const explain = ({ message, cards, resolutions }: Conflict) =>
  `${message}. You can ${resolutions.map((resolution) => (resolution === "remove_constraint" && cards.length > 1 ? "unlock a card" : HINTS[resolution])).join(" or ")}.`;
