import { hasType } from "../commander/card-facts.ts";
import { DECK_SIZE } from "../commander/config.ts";
import type { CommanderDeck, RulesCard } from "../commander/types.ts";
import { analyzeRoles, type RoleAnalysis, rolesOf } from "./card-roles.ts";
import { barsTwoCardCombos } from "./combos.ts";
import type { ManaAnalysis } from "./mana.ts";
import { fitsPart, THEMES, type Theme, type ThemeId } from "./themes.ts";

export type ProblemCode =
  | "too_few_lands"
  | "missing_color_sources"
  | "package_missing_part"
  | "cards_work_against_plan"
  | "too_few_threats"
  | "too_little_interaction"
  | "too_little_card_draw"
  | "too_little_ramp"
  | "curve_too_high"
  | "too_many_lands"
  | "commander_unprotected"
  | "two_card_combo";

export interface Problem {
  code: ProblemCode;
  message: string;
  /** What usually helps. */
  advice: string;
  /** Oracle IDs of the cards behind it, if it is about certain cards. */
  cards: string[];
}

/**
 * Where a warning starts. Each limit is near the edge of what Wizards' own Commander decks do, so an
 * ordinary deck sees few warnings or none.
 */
const LIMITS = {
  landsBelowRange: 2,
  landsAboveRange: 3,
  colorChance: 0.4,
  averageManaValue: 4.3,
  threats: 14,
  answers: 7,
  cardDraw: 5,
  ramp: 5,
  protection: 3,
  graveyardCards: 3,
};

const COLOR_NAMES = {
  W: "white",
  U: "blue",
  B: "black",
  R: "red",
  G: "green",
  C: "colorless",
};

/** Payoffs that do nothing alone, checked even without a theme. Names are from that theme's parts. */
const PAIRS: {
  theme: ThemeId;
  payoff: string;
  atLeast: number;
  needs: string;
  atMost: number;
}[] = [
  {
    theme: "aristocrats",
    payoff: "Death payoffs",
    atLeast: 3,
    needs: "Creature sacrifice outlets",
    atMost: 0,
  },
  {
    theme: "reanimator",
    payoff: "Reanimation",
    atLeast: 3,
    needs: "Graveyard fillers",
    atMost: 0,
  },
  {
    theme: "landfall",
    payoff: "Landfall payoffs",
    atLeast: 3,
    needs: "Extra land drops and land ramp",
    atMost: 0,
  },
  {
    theme: "spellslinger",
    payoff: "Spell payoffs",
    atLeast: 4,
    needs: "Instants and sorceries",
    atMost: 12,
  },
];

/** Lasting effects that shut off everyone's graveyard, yours included. */
const STOPS_ALL_GRAVEYARDS = [
  /^(?:if|whenever) (?:a|another) (?:card|card or token|permanent|creature) (?:would be|is) put into a graveyard(?: from anywhere)?, exile/im,
  /^(?:creature|permanent|nonland permanent) cards in graveyards (?:and libraries )?can't enter the battlefield/im,
  /^cards in graveyards can't be the targets/im,
];

const strayPairs = (
  card: RulesCard,
  tags: readonly string[],
  theme: ThemeId | undefined,
) =>
  PAIRS.filter(
    (pair) =>
      pair.theme !== theme &&
      fitsNamedPart(pair.theme, pair.payoff, card, tags),
  );

const partOf = (theme: ThemeId, name: string) =>
  (THEMES[theme] as Theme).parts.find((part) => part.name === name);
const fitsNamedPart = (
  theme: ThemeId,
  name: string,
  card: RulesCard,
  tags: readonly string[],
) => {
  const part = partOf(theme, name);
  return part !== undefined && fitsPart(part, card, tags);
};

/** A payoff for another theme that would do nothing without that theme's other half. */
export const isStrayPayoff = (
  card: RulesCard,
  tags: readonly string[],
  theme: ThemeId | undefined,
) => strayPairs(card, tags, theme).length > 0;

/** Whether a deck has enough of the other half for its stray payoffs to work anyway. */
export const supportsPayoff = (
  card: RulesCard,
  tags: readonly string[],
  theme: ThemeId | undefined,
  list: readonly { card: RulesCard; tags: readonly string[] }[],
) =>
  strayPairs(card, tags, theme).every(
    (pair) =>
      // Every deck plays lands, so landfall always does something.
      pair.theme === "landfall" ||
      list.filter((other) =>
        fitsNamedPart(pair.theme, pair.needs, other.card, other.tags),
      ).length >=
        (partOf(pair.theme, pair.needs)?.goal.min ?? 0) / 2,
  );

export const stopsAllGraveyards = (card: RulesCard) =>
  STOPS_ALL_GRAVEYARDS.some((pattern) =>
    pattern.test(card.faces[0]?.oracleText ?? ""),
  );

/** Something that can win by attacking or by itself. */
export function isThreat(card: RulesCard, tags: readonly string[]): boolean {
  const { power } = card.faces[0] ?? {};
  return (
    (hasType(card, "Creature") &&
      (Number(power) >= 2 || /\*/.test(power ?? ""))) ||
    hasType(card, "Planeswalker") ||
    rolesOf(tags).some((role) => role === "token_maker" || role === "finisher")
  );
}

/**
 * The most important problems in a full deck, worst first. Null if the deck is not full. Without tags, only mana is checked. These are
 * warning signs to look at, not proof that a deck is bad.
 */
export function findProblems(
  deck: CommanderDeck,
  cards: ReadonlyMap<string, RulesCard>,
  mana: ManaAnalysis,
  tagged?: {
    tagsOf: ReadonlyMap<string, readonly string[]>;
    roles: RoleAnalysis;
  },
  /** Every two-card combo that could be in the deck, by Oracle ID, and the bracket it is for. */
  combos?: {
    pairs: readonly (readonly [string, string])[];
    bracket: number | undefined;
  },
): Problem[] | null {
  const list = [
    ...deck.commanders.map((oracleId) => ({ oracleId, quantity: 1 })),
    ...deck.cards,
  ].flatMap(({ oracleId, quantity }) => {
    const card = cards.get(oracleId);
    return card ? [{ oracleId, quantity, card }] : [];
  });
  const size =
    deck.commanders.length +
    deck.cards.reduce((sum, card) => sum + card.quantity, 0);
  if (size < DECK_SIZE) return null;

  const problems: Problem[] = [];
  const report = (
    code: ProblemCode,
    message: string,
    advice: string,
    about: string[] = [],
  ) => problems.push({ code, message, advice, cards: about });

  if (combos && barsTwoCardCombos(combos.bracket)) {
    const have = new Set(list.map(({ oracleId }) => oracleId));
    const pairs = combos.pairs.filter((pair) =>
      pair.every((id) => have.has(id)),
    );
    if (pairs.length > 0)
      report(
        "two_card_combo",
        `${pairs.length} two-card ${pairs.length === 1 ? "combo" : "combos"}, which bracket ${combos.bracket} leaves out unless your group agrees.`,
        "Swap one of the cards, ask your group, or aim for bracket 4. If you did not mean to have it, you can also just not use it.",
        [...new Set(pairs.flat())],
      );
  }

  const range = tagged?.roles.suggestedLands;
  // A spell with a land on the back can fill in for a missing land.
  const landsAtMost = mana.lands + mana.spellsWithLandBack;
  if (range && landsAtMost <= range.min - LIMITS.landsBelowRange)
    report(
      "too_few_lands",
      `Too few lands for these costs: ${mana.lands}, where ${range.min} to ${range.max} would fit.`,
      "Add lands, or swap expensive cards for cheaper ones.",
    );

  for (const { color, lands, hardest } of mana.colors)
    if (hardest && hardest.chance < LIMITS.colorChance)
      report(
        "missing_color_sources",
        `Too few ${COLOR_NAMES[color]} lands: ${lands} ${lands === 1 ? "makes" : "make"} it, so your hardest ${COLOR_NAMES[color]} card can rarely be cast on time.`,
        `Add lands that make ${COLOR_NAMES[color]}, or cut cards that need a lot of it.`,
        [hardest.oracleId],
      );

  if (tagged) {
    const { tagsOf, roles } = tagged;
    const tags = (oracleId: string) => tagsOf.get(oracleId) ?? [];
    const partsOf = (theme: ThemeId) =>
      analyzeRoles({ ...deck, theme }, cards, tagsOf).parts;
    const countOf = (test: (item: (typeof list)[number]) => boolean) =>
      list.filter(test).reduce((sum, { quantity }) => sum + quantity, 0);

    for (const { theme, payoff, atLeast, needs, atMost } of PAIRS) {
      // The chosen theme is checked below, against its own goals.
      if (theme === deck.theme) continue;
      const parts = partsOf(theme);
      const have = parts.find(({ name }) => name === payoff);
      const lack = parts.find(({ name }) => name === needs);
      if (have && lack && have.count >= atLeast && lack.count <= atMost)
        report(
          "package_missing_part",
          `${have.count} ${payoff.toLowerCase()}, but ${lack.count === 0 ? "no" : `only ${lack.count}`} ${needs.toLowerCase()} to go with them.`,
          `Add ${needs.toLowerCase()}, or cut these payoffs.`,
          have.cards,
        );
    }
    const theme: Theme | undefined = deck.theme && THEMES[deck.theme];
    if (theme)
      for (const { name, count, goal } of roles.parts)
        if (count < goal.min / 2)
          report(
            "package_missing_part",
            `Your ${theme.name.toLowerCase()} theme is missing a part: ${name.toLowerCase()}. You have ${count}, and about ${goal.aim} is a good start.`,
            "Add some, or choose a theme closer to what the deck does.",
          );

    const usesGraveyard = countOf(
      ({ oracleId }) =>
        tags(oracleId).includes("reanimate-creature") ||
        rolesOf(tags(oracleId)).includes("recursion"),
    );
    const stoppers = list.filter(({ card }) => stopsAllGraveyards(card));
    if (
      stoppers.length > 0 &&
      (usesGraveyard >= LIMITS.graveyardCards || deck.theme === "reanimator")
    )
      report(
        "cards_work_against_plan",
        `This deck brings cards back from the graveyard, but also shuts off every graveyard, including yours.`,
        "Use graveyard hate that only affects opponents.",
        stoppers.map(({ oracleId }) => oracleId),
      );

    const threats = countOf(({ oracleId, card }) =>
      isThreat(card, tags(oracleId)),
    );
    if (threats < LIMITS.threats)
      report(
        "too_few_threats",
        `Few ways to win: ${threats} ${threats === 1 ? "card" : "cards"} that can attack well, make creatures or end the game.`,
        "Add creatures or finishers. If you plan to win with a combo, you can ignore this.",
      );

    const answers = partsOf("control")[0]?.count ?? 0;
    if (answers < LIMITS.answers)
      report(
        "too_little_interaction",
        `Few answers to opponents: ${answers} removal spells, board wipes and counterspells.`,
        "Add removal so one strong card cannot beat you.",
      );

    const roleCount = (role: string) =>
      roles.roles.find((entry) => entry.role === role)?.count ?? 0;
    if (roleCount("card_draw") < LIMITS.cardDraw)
      report(
        "too_little_card_draw",
        `Little card draw: ${roleCount("card_draw")}. You may run out of things to do.`,
        "Add cards that draw more than one card.",
      );
    if (roleCount("ramp") < LIMITS.ramp)
      report(
        "too_little_ramp",
        `Little ramp: ${roleCount("ramp")}. You may fall behind on mana.`,
        "Add mana rocks or land ramp.",
      );
    if (theme?.needsCommander && roleCount("protection") < LIMITS.protection)
      report(
        "commander_unprotected",
        `This theme leans on your commander, but only ${roleCount("protection")} ${roleCount("protection") === 1 ? "card protects" : "cards protect"} it.`,
        "Add protection, or a second way to win.",
      );
  }

  if (mana.averageManaValue > LIMITS.averageManaValue)
    report(
      "curve_too_high",
      `Expensive overall: cards cost ${mana.averageManaValue.toFixed(1)} on average.`,
      "Swap some costly cards for ones you can play in the first three turns.",
    );
  if (range && mana.lands >= range.max + LIMITS.landsAboveRange)
    report(
      "too_many_lands",
      `More lands than these costs need: ${mana.lands}, where ${range.min} to ${range.max} would fit.`,
      "Swap a few lands for spells, unless the deck uses extra lands.",
    );
  return problems;
}
