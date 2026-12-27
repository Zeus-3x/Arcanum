import type { Conflict, Resolution } from "@arcanum/core";

const HINTS: Record<Resolution, string> = {
  remove_constraint: "unlock it",
  reduce_quantity: "lock fewer copies",
  change_commander: "change the commander",
  choose_color: "choose a color",
  remove_from_deck: "remove it from the deck",
  confirm_commander_change: "confirm the change",
};

/** A conflict and the ways out of it, as sentences. */
export const explain = ({ message, resolutions }: Conflict) =>
  `${message}. You can ${resolutions.map((resolution) => HINTS[resolution]).join(" or ")}.`;
