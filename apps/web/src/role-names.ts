import type { Role } from "@arcanum/core";

export const ROLE_NAMES: Record<Role, string> = {
  ramp: "Ramp",
  card_draw: "Card draw",
  spot_removal: "Single removal",
  sweeper: "Board wipes",
  card_selection: "Card selection",
  tutor: "Tutors",
  recursion: "Recursion",
  stack_interaction: "Counterspells",
  protection: "Protection",
  graveyard_interaction: "Graveyard hate",
  land_interaction: "Land removal",
  resource_denial: "Taxes and limits",
  burst_mana: "Burst mana",
  cost_reduction: "Cost reduction",
  sacrifice_outlet: "Sacrifice outlets",
  token_maker: "Token makers",
  mana_sink: "Mana sinks",
  finisher: "Finishers",
};
