import type {
  BuildReason,
  GuideStep,
  Package,
  PackageAim,
  WeakReason,
} from "@arcanum/core";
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
      : step === "combo"
        ? "A winning combo"
        : goalName(step);

/** "typal-goblin" and "synergy-artifact" read better the other way around. */
export const tagName = (tag: string) =>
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
    case "combo":
      return `Combo with ${reason.with.join(" and ")}: ${reason.result}.`;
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

const dollars = (usd: number) => `$${usd.toFixed(2)}`;

/** What a package of changes is for: a short title, and why it is suggested. */
export function explainPackage(aim: PackageAim): {
  title: string;
  why: string;
} {
  switch (aim.kind) {
    case "goal": {
      const name = goalName(aim.goal);
      return {
        title: `More: ${name.toLowerCase()}`,
        why: `You have ${aim.from}, and about ${aim.aim} is a good number. This takes you to ${aim.to}.`,
      };
    }
    case "more_lands":
      return {
        title: "More lands",
        why: `${aim.from} is few for what your cards cost. This takes you to ${aim.to}.`,
      };
    case "fewer_lands":
      return {
        title: "Fewer lands",
        why: `${aim.from} is more than your cards need. This takes you to ${aim.to} and adds cards that do something.`,
      };
    case "curve":
      return {
        title: "Cheaper cards to cast",
        why: `Your cards cost ${aim.from.toFixed(1)} mana on average, so early turns can pass with nothing to do. This takes you to ${aim.to.toFixed(1)}.`,
      };
    case "budget":
      return {
        title: "Cheaper cards to buy",
        why:
          aim.to <= aim.budget
            ? `The deck costs ${dollars(aim.from)}, over your budget of ${dollars(aim.budget)}. This takes it to ${dollars(aim.to)}.`
            : `The deck costs ${dollars(aim.from)}, over your budget of ${dollars(aim.budget)}. This takes it to ${dollars(aim.to)}, and more steps can follow.`,
      };
  }
}

export interface Comparison {
  name: string;
  from: string;
  to: string;
  /** About what to aim for, if there is such a number. */
  aim?: string;
}

/** The numbers a package changes, from most to least about its cards. */
export function comparePackage({
  before,
  after,
  goals,
}: Pick<Package, "before" | "after" | "goals">): Comparison[] {
  const percent = (chance: number) => `${Math.round(chance * 100)}%`;
  const color = (from: number, name: keyof typeof COLOR_NAMES | "C") => ({
    name:
      name === "C" ? "Lands for colorless" : `Lands for ${COLOR_NAMES[name]}`,
    from: String(from),
    to: String(after.colors.find((c) => c.color === name)?.lands ?? from),
  });
  return [
    ...goals.map(({ goal, from, to, aim }) => ({
      name: goalName(goal),
      from: String(from),
      to: String(to),
      aim: String(aim),
    })),
    { name: "Lands", from: String(before.lands), to: String(after.lands) },
    ...before.colors.map(({ color: name, lands }) => color(lands, name)),
    {
      name: "A land on each of turns 1 to 4",
      from: percent(before.fourLands),
      to: percent(after.fourLands),
    },
    {
      name: "Average mana cost",
      from: before.averageManaValue.toFixed(2),
      to: after.averageManaValue.toFixed(2),
    },
    {
      name: "Cards still to buy",
      from: dollars(before.toBuy),
      to: dollars(after.toBuy),
    },
  ].filter(({ from, to }) => from !== to);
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
