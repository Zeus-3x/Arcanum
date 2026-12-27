import type { BuildReason, GuideStep, WeakReason } from "@arcanum/core";
import { ROLE_NAMES } from "./role-names.ts";

export const COLOR_NAMES = {
  W: "white",
  U: "blue",
  B: "black",
  R: "red",
  G: "green",
};

/** The name of a goal in a `BuildReason` or `Swap`. */
export const goalName = (goal: string) =>
  goal === "threat"
    ? "Ways to win"
    : ((ROLE_NAMES as Record<string, string>)[goal] ?? goal);

/** The name of a step in a guided build. */
export const stepName = ({ step }: Pick<GuideStep, "step">) =>
  step === "open_slots"
    ? "All nonland cards"
    : step === "lands"
      ? "Lands"
      : goalName(step);

/** "typal-goblin" and "synergy-artifact" read better the other way around. */
const tagName = (tag: string) =>
  tag
    .replace(/^(typal|synergy)-(.*)$/, "$2 $1")
    .replace(/-matters?$/, "")
    .replaceAll("-", " ");

/** "lifegain" already covers "repeatable-lifegain". */
const withoutRepeats = (tags: string[]) =>
  tags.filter(
    (tag) => !tags.some((other) => other !== tag && tag.includes(other)),
  );

/** Why a card is offered for a step. The steps show the numbers, so this only names what else it does. */
export function explainOption(reasons: BuildReason[], step: string): string {
  const others = reasons.flatMap((reason) =>
    reason.kind === "need" && reason.goal !== step
      ? [goalName(reason.goal)]
      : [],
  );
  return [
    ...(others.length > 0
      ? [
          `${step === "open_slots" ? "Helps" : "Also helps"} with: ${others.join(", ")}.`,
        ]
      : []),
    ...reasons.flatMap((reason) =>
      reason.kind === "need"
        ? []
        : reason.kind === "best_left"
          ? ["A good card, though no step needs it."]
          : [explainReason(reason)],
    ),
  ].join(" ");
}

/** One reason for adding a card, as a sentence. */
export function explainReason(reason: BuildReason): string {
  switch (reason.kind) {
    case "need":
      return `${goalName(reason.goal)}: the deck had ${reason.had} and aims for about ${reason.aim}.`;
    case "commander":
      return `Shares this with your commander: ${withoutRepeats(reason.tags).map(tagName).join(", ")}.`;
    case "printed":
      return `Often reprinted: ${reason.sets} sets.`;
    case "locked":
      return "You locked it.";
    case "preferred":
      return "You prefer it.";
    case "owned":
      return "You own it.";
    case "land":
      return `Makes or finds ${reason.colors.map((color) => COLOR_NAMES[color]).join(", ")} mana.`;
    case "basic_land":
      return "Basic lands fill the rest, split by the colors your cards need.";
    case "best_left":
      return "Nothing in particular was missing. It scored best of the cards left.";
  }
}

/** One reason a card is among the weakest, as a sentence. */
export function explainWeakness(reason: WeakReason): string {
  switch (reason.kind) {
    case "lacks":
      return `Needs ${reason.type} cards, and the deck has ${reason.count === 0 ? "none" : `only ${reason.count}`}.`;
    case "stray":
      return "Rewards a plan this deck does not follow.";
    case "no_job":
      return "Fills none of the deck's goals and shares nothing with your commander.";
    case "enough":
      return `${goalName(reason.goal)}: you have ${reason.count}, and about ${reason.aim} is enough.`;
    case "costly":
      return `Costs ${reason.manaValue} mana in a deck that is already expensive.`;
    case "no_colors":
      return "Makes none of your colors and does nothing else.";
    case "tapped":
      return "Usually enters tapped, which costs you time.";
    case "land_cost":
      return "Its mana costs something extra or depends on your other cards.";
    case "outclassed":
      return "Nothing is wrong with it, but another card should help more.";
  }
}
