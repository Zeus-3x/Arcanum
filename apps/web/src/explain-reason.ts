import type { BuildReason } from "@arcanum/core";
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

/** "typal-goblin" and "synergy-artifact" read better the other way around. */
const tagName = (tag: string) =>
  tag
    .replace(/^(typal|synergy)-(.*)$/, "$2 $1")
    .replace(/-matters$/, "")
    .replaceAll("-", " ");

/** "lifegain" already covers "repeatable-lifegain". */
const withoutRepeats = (tags: string[]) =>
  tags.filter(
    (tag) => !tags.some((other) => other !== tag && tag.includes(other)),
  );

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
