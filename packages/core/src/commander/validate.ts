import {
  COLORS,
  frontText,
  identityOf,
  isBasicLand,
  isMeldResult,
} from "./card-facts.ts";
import { canBeCommander, canPair } from "./commanders.ts";
import { checkCompanionRule } from "./companions.ts";
import {
  BANNED_COMPANIONS,
  CHOSEN_COLOR_COMMANDERS,
  COPY_LIMITS,
  DECK_SIZE,
  MAX_COMMANDERS,
} from "./config.ts";
import { type Rulebreaker, rulebreakerOf } from "./rulebreakers.ts";
import type {
  Color,
  CommanderDeck,
  Issue,
  IssueCode,
  RulesCard,
  ValidationResult,
} from "./types.ts";

const list = (colors: Iterable<Color>) => [...colors].join("") || "colorless";

/**
 * Checks a deck against the Commander rules. Rules and sources are in research/rules.md.
 *
 * Brackets are guidance, not legality, so they are not checked here.
 */
export function validateCommanderDeck(
  deck: CommanderDeck,
  catalog: ReadonlyMap<string, RulesCard>,
  today = new Date().toISOString().slice(0, 10),
): ValidationResult {
  const issues: Issue[] = [];
  const report = (
    code: IssueCode,
    message: string,
    cards: string[] = [],
    severity: Issue["severity"] = "error",
  ) => {
    issues.push({ code, severity, message, cards });
  };
  const find = (oracleId: string): RulesCard | undefined => {
    const card = catalog.get(oracleId);
    if (!card)
      report("unknown_card", "This card is not in the catalog", [oracleId]);
    return card;
  };

  const commanders = deck.commanders.flatMap((id) => find(id) ?? []);
  checkCommanders(deck, commanders, report);

  const rules: Rulebreaker[] = [];
  for (const commander of commanders) {
    const rule = rulebreakerOf(commander);
    if (rule === "unsupported") {
      report(
        "unsupported_rule",
        `${commander.name} changes deck construction in a way we do not support yet`,
        [commander.oracleId],
        "unverified",
      );
    } else if (rule) rules.push(rule);
  }

  const identity = new Set<Color>();
  for (const commander of commanders) {
    const chosen = deck.chosenColors?.[commander.oracleId];
    if (!CHOSEN_COLOR_COMMANDERS.has(commander.oracleId)) {
      for (const color of identityOf(commander)) identity.add(color);
    } else if (chosen) identity.add(chosen);
    else
      report("missing_color_choice", `Choose a color for ${commander.name}`, [
        commander.oracleId,
      ]);
  }

  // Combine repeated entries so that splitting copies across rows cannot hide them.
  const copies = new Map<string, number>();
  const add = (id: string, quantity: number) =>
    copies.set(id, (copies.get(id) ?? 0) + quantity);
  for (const id of deck.commanders) add(id, 1);
  for (const { oracleId, quantity } of deck.cards) {
    if (Number.isSafeInteger(quantity) && quantity > 0) add(oracleId, quantity);
    else
      report(
        "invalid_quantity",
        `${quantity} is not a valid number of copies`,
        [oracleId],
      );
  }

  checkSize(copies, rules, report);

  const commanderIds = new Set(deck.commanders);
  const extraColors = new Map<Color, string[]>();
  for (const [id, quantity] of copies) {
    const card = commanderIds.has(id) ? catalog.get(id) : find(id);
    if (!card) continue;
    checkLegality(card, today, report);
    checkCopies(card, quantity, report);
    if (commanderIds.has(id)) continue;

    const outside = [...identityOf(card)].filter(
      (color) => !identity.has(color),
    );
    if (outside.length === 0 || rules.some((rule) => rule.allows?.(card)))
      continue;
    if (rules.some((rule) => rule.allowsOneExtraColor?.(card))) {
      for (const color of outside)
        extraColors.set(color, [...(extraColors.get(color) ?? []), id]);
    } else {
      report(
        "outside_color_identity",
        `${card.name} needs ${list(outside)}, but the commander allows ${list(identity)}`,
        [id],
      );
    }
  }
  if (extraColors.size > 1) {
    report(
      "too_many_extra_colors",
      `Only one extra color is allowed, but these cards add ${list(extraColors.keys())}`,
      [...new Set([...extraColors.values()].flat())],
    );
  }

  if (deck.companion !== undefined) {
    const companion = find(deck.companion);
    if (companion)
      checkCompanion(companion, copies, catalog, identity, today, report);
  }

  return {
    status: issues.some((issue) => issue.severity === "error")
      ? "illegal"
      : issues.some((issue) => issue.severity === "unverified")
        ? "unverified"
        : "legal",
    issues,
    colorIdentity: COLORS.filter((color) => identity.has(color)),
  };
}

type Report = (
  code: IssueCode,
  message: string,
  cards?: string[],
  severity?: Issue["severity"],
) => void;

function checkCommanders(
  deck: CommanderDeck,
  found: RulesCard[],
  report: Report,
) {
  if (deck.commanders.length === 0)
    return report("no_commander", "Choose a commander");
  if (deck.commanders.length > MAX_COMMANDERS) {
    return report(
      "too_many_commanders",
      `A deck can have at most ${MAX_COMMANDERS} commanders`,
      [...deck.commanders],
    );
  }
  const [first, second] = found;
  if (deck.commanders.length === 1) {
    if (first && !canBeCommander(first))
      report(
        "ineligible_commander",
        `${first.name} cannot be a commander on its own`,
        [first.oracleId],
      );
  } else if (first && second && !canPair(first, second)) {
    report(
      "invalid_commander_pair",
      `${first.name} and ${second.name} cannot be commanders together`,
      [first.oracleId, second.oracleId],
    );
  }
}

function checkSize(
  copies: ReadonlyMap<string, number>,
  rules: Rulebreaker[],
  report: Report,
) {
  const size = [...copies.values()].reduce(
    (total, quantity) => total + quantity,
    0,
  );
  const noMaximum = rules.some((rule) => rule.noMaximumSize);
  if (size < DECK_SIZE || (size > DECK_SIZE && !noMaximum)) {
    report(
      "wrong_deck_size",
      `The deck has ${size} cards and needs ${noMaximum ? "at least" : "exactly"} ${DECK_SIZE}, including commanders`,
    );
  }
}

function checkLegality(card: RulesCard, today: string, report: Report) {
  const upcoming =
    card.releasedAt && card.releasedAt > today ? card.releasedAt : undefined;
  if (isMeldResult(card)) {
    report(
      "not_legal_card",
      `${card.name} is made by melding two cards, so it cannot be in a deck itself`,
      [card.oracleId],
    );
    return;
  }
  const legality = card.legalities.commander;
  if (legality === "banned")
    report("banned_card", `${card.name} is banned in Commander`, [
      card.oracleId,
    ]);
  else if (legality !== "legal")
    report(
      "not_legal_card",
      upcoming
        ? `${card.name} is not legal in Commander yet. It comes out on ${upcoming}`
        : `${card.name} is not legal in Commander`,
      [card.oracleId],
    );
  else if (upcoming)
    report(
      "not_released",
      `${card.name} is not out until ${upcoming}`,
      [card.oracleId],
      "warning",
    );
}

function checkCopies(card: RulesCard, quantity: number, report: Report) {
  if (quantity === 1 || isBasicLand(card)) return;
  const limit = COPY_LIMITS.get(card.oracleId);
  if (limit === null) return;
  if (
    limit === undefined &&
    /\bdeck can have (any number of|up to \w+) cards named\b/.test(
      frontText(card),
    )
  ) {
    report(
      "unsupported_rule",
      `${card.name} sets its own copy limit, which we do not support yet`,
      [card.oracleId],
      "unverified",
    );
  } else if (quantity > (limit ?? 1)) {
    report(
      "too_many_copies",
      `The deck has ${quantity} copies of ${card.name}; the limit is ${limit ?? 1}`,
      [card.oracleId],
    );
  }
}

function checkCompanion(
  card: RulesCard,
  copies: ReadonlyMap<string, number>,
  catalog: ReadonlyMap<string, RulesCard>,
  identity: ReadonlySet<Color>,
  today: string,
  report: Report,
) {
  const id = [card.oracleId];
  if (!card.keywords.includes("Companion"))
    return report(
      "not_a_companion",
      `${card.name} does not have companion`,
      id,
    );
  checkLegality(card, today, report);
  if (BANNED_COMPANIONS.has(card.oracleId))
    report("banned_companion", `${card.name} is banned as a companion`, id);
  if (copies.has(card.oracleId))
    report(
      "companion_in_deck",
      `${card.name} cannot be both the companion and in the deck`,
      id,
    );
  const outside = [...identityOf(card)].filter((color) => !identity.has(color));
  if (outside.length > 0) {
    report(
      "outside_color_identity",
      `${card.name} needs ${list(outside)}, but the commander allows ${list(identity)}`,
      id,
    );
  }
  const deck = [...copies.keys()].flatMap(
    (oracleId) => catalog.get(oracleId) ?? [],
  );
  const size = [...copies.values()].reduce(
    (total, quantity) => total + quantity,
    0,
  );
  const result = checkCompanionRule(card, deck, size);
  if (!result) {
    report(
      "companion_condition_unchecked",
      `Check that your deck meets ${card.name}'s companion condition`,
      id,
      "unverified",
    );
    return;
  }
  const names = (cards: RulesCard[]) => {
    const shown = cards
      .slice(0, 3)
      .map((failing) => failing.name)
      .join(", ");
    return cards.length > 3 ? `${shown} and ${cards.length - 3} more` : shown;
  };
  const { condition, failing, unclear } = result;
  if (failing === "deck")
    report(
      "companion_condition",
      `${card.name} cannot be your companion. ${condition}`,
      id,
    );
  else if (failing.length > 0)
    report(
      "companion_condition",
      `${card.name} cannot be your companion because of ${names(failing)}. ${condition}`,
      failing.map((other) => other.oracleId),
    );
  if (unclear.length > 0)
    report(
      "companion_condition_unchecked",
      `Check whether ${names(unclear)} fits ${card.name}'s condition. ${condition}`,
      unclear.map((other) => other.oracleId),
      "unverified",
    );
}
