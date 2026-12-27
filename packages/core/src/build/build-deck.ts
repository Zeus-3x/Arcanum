import { cheapHelp, mostLands } from "../analysis/card-roles.ts";
import { checkBuildRequest } from "../build-request.ts";
import { isBasicLand } from "../commander/card-facts.ts";
import { COMPANIONS, DECK_SIZE } from "../commander/config.ts";
import type { Color, CommanderDeck, RulesCard } from "../commander/types.ts";
import { validateCommanderDeck } from "../commander/validate.ts";
import type { Conflict } from "../constraints.ts";
import { colorShares, colorsGiven, splitBasics } from "./build-lands.ts";
import { completeCombos, rankCombos, winningResult } from "./plan-combo.ts";
import {
  type BuildInput,
  type BuildReason,
  indexCards,
  isLand,
  known,
  openWorkbench,
  PRICE_SHARE,
  type Spell,
  sum,
  type WinningCombo,
} from "./workbench.ts";

export type BuildResult =
  | {
      ok: true;
      deck: CommanderDeck;
      /** Copies added. */
      added: number;
      /** For each card that was not in the deck before, most important first. */
      reasons: Map<string, BuildReason[]>;
      /** Things the player should know, such as too few owned cards. */
      notes: string[];
    }
  | { ok: false; conflicts: Conflict[] };

const LAND_BUDGET = 0.12;

/** The most one card may cost when `slots` more must come out of the same money. */
export const mostToSpend = (money: number, slots: number) =>
  Math.min(money, (money / Math.max(1, slots)) * PRICE_SHARE);
/** Money kept back for lands. Without a budget there is nothing to keep back. */
export const landMoneyFrom = (money: number, colors: number) =>
  colors > 1 && Number.isFinite(money) ? money * LAND_BUDGET : 0;

/** Lands above the usual number before we say so. */
const EXTRA_LANDS = 3;

/** The deck with every locked card in it and the slots still empty, or what makes building impossible. */
export function startBuild(
  input: BuildInput,
):
  | { ok: true; start: Map<string, number>; room: number }
  | { ok: false; conflicts: Conflict[] } {
  const { deck, constraints, limits, supply } = input;
  const { cards } = indexCards(input);

  const check = checkBuildRequest(deck, constraints, limits, cards, supply);
  if (check.status === "needs_commander")
    return refuse("needs_commander", "Choose a commander before building", [
      "change_commander",
    ]);
  if (check.status === "impossible")
    return { ok: false, conflicts: check.conflicts };

  const start = new Map(
    deck.cards.map(({ oracleId, quantity }) => [oracleId, quantity]),
  );
  for (const { oracleId, kind, quantity } of constraints)
    if (kind === "require" && !deck.commanders.includes(oracleId))
      start.set(oracleId, Math.max(quantity, start.get(oracleId) ?? 0));

  const bigger =
    COMPANIONS.get(deck.companion ?? "")?.rule === "twenty_extra_cards";
  const room =
    DECK_SIZE +
    (bigger ? 20 : 0) -
    deck.commanders.length -
    sum(start.values());
  if (room <= 0)
    return refuse(
      "deck_full",
      room === 0
        ? "The deck is already full"
        : "The deck and locked cards take more slots than a deck has",
      ["remove_from_deck"],
    );
  return checkKept(input, start, cards) ?? { ok: true, start, room };
}

/**
 * Fills a deck to its full size. It adds one card at a time, choosing what the deck needs most, then
 * lands to match. The same input always gives the same deck. Every lock, exclusion and limit holds, or
 * it returns the conflicts instead.
 */
export function buildDeck(input: BuildInput): BuildResult {
  const { deck } = input;
  const { cards } = indexCards(input);
  const started = startBuild(input);
  if (!started.ok) return started;
  const { start, room } = started;

  const bench = openWorkbench(input, start);
  const { identity, commanders, tagsOf, theme, counts, spells } = bench;
  const { basics, startSpells, cents, fitsBracket, noteCard } = bench;
  if (basics.length === 0) {
    const excluded = input.constraints.flatMap(({ oracleId, kind }) => {
      const card = cards.get(oracleId);
      return kind === "exclude" && card && isBasicLand(card) ? [oracleId] : [];
    });
    if (excluded.length > 0)
      return {
        ok: false,
        conflicts: [
          {
            code: "basic_lands_excluded",
            message:
              "You excluded every basic land that this deck could use, and it needs some",
            cards: excluded,
            resolutions: ["allow_card"],
          },
        ],
      };
  }
  let { money } = bench;
  const landMoney = landMoneyFrom(money, identity.length);

  const startLands = known(start, cards).filter(({ card }) => isLand(card));
  const landsNow = startLands.reduce((n, { quantity }) => n + quantity, 0);
  let spellCount = startSpells.reduce((n, { quantity }) => n + quantity, 0);
  let manaValue = startSpells.reduce(
    (n, { card, quantity }) => n + card.manaValue * quantity,
    0,
  );
  let cheap = startSpells.reduce(
    (n, { card, quantity }) =>
      n + (cheapHelp(card, tagsOf.get(card.oracleId) ?? []) ? quantity : 0),
    0,
  );
  const landsWanted = () =>
    Math.round(
      ((theme?.lands?.aim ??
        mostLands(spellCount ? manaValue / spellCount : 3, cheap) - 1) *
        (room + sum(start.values()))) /
        99,
    );

  const picked: Spell[] = [];
  const inDeck = new Set(deck.cards.map(({ oracleId }) => oracleId));
  const reasons = new Map<string, BuildReason[]>(
    [...start.keys()]
      .filter((id) => !inDeck.has(id))
      .map((id) => [id, [{ kind: "locked" }]]),
  );
  const pick = (spell: Spell, why: BuildReason[]) => {
    spell.used = true;
    picked.push(spell);
    money -= cents(spell.id);
    noteCard(spell.id);
    spellCount++;
    manaValue += spell.card.manaValue;
    if (cheapHelp(spell.card, tagsOf.get(spell.id) ?? [])) cheap++;
    reasons.set(spell.id, why);
    for (const index of spell.fits) counts[index] = (counts[index] ?? 0) + 1;
  };
  if (bench.wantsCombo) addCombo();
  while (picked.length + Math.max(0, landsWanted() - landsNow) < room) {
    const left = room - picked.length - Math.max(0, landsWanted() - landsNow);
    const most = Math.max(0, money - landMoney);
    const share = mostToSpend(most, left);
    const high = bench.isExpensive(manaValue, spellCount);
    const needs = bench.needs();
    let best: Spell | undefined;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const spell of spells) {
      if (spell.used) continue;
      const price = cents(spell.id);
      if (price > share || !fitsBracket(spell.id)) continue;
      const score = bench.scoreNow(spell, needs, high);
      if (score > bestScore) {
        best = spell;
        bestScore = score;
      }
    }
    if (!best) break;
    pick(best, bench.reasonsFor(best, needs));
  }

  const finalCards = new Map(start);
  for (const { id } of picked) finalCards.set(id, 1);
  const landRoom = room - picked.length;
  addLands(landRoom);

  const result: CommanderDeck = {
    ...deck,
    cards: [...finalCards].map(([oracleId, quantity]) => ({
      oracleId,
      quantity,
    })),
  };
  const { status, issues } = validateCommanderDeck(result, cards);
  const broken = checkKept(input, finalCards, cards);
  if (status === "illegal" || broken)
    throw new Error(
      `The builder made a deck that breaks a rule: ${[
        ...issues.filter(({ severity }) => severity === "error"),
        ...(broken?.conflicts ?? []),
      ]
        .map(({ message }) => message)
        .join("; ")}`,
    );
  const extra = landsNow + landRoom - landsWanted();
  return {
    ok: true,
    deck: result,
    added: room,
    reasons,
    notes:
      extra >= EXTRA_LANDS
        ? [
            `Only ${picked.length} fitting cards were available, so about ${extra} basic lands fill the remaining slots.`,
          ]
        : [],
  };

  /** The best combo for this deck, unless it has one. Tutors are a goal of their own in these brackets. */
  function addCombo() {
    const have = new Set([...deck.commanders, ...start.keys()]);
    const combos = input.combos ?? [];
    if (completeCombos(combos, have).length > 0) return;
    const [plan] = rankCombos(combos, bench, have, money);
    if (!plan || plan.missing.length > room) return;
    const needs = bench.needs();
    for (const spell of plan.missing)
      pick(spell, [
        comboReason(plan.combo, spell.id, cards),
        ...bench
          .reasonsFor(spell, needs)
          .filter(({ kind }) => kind !== "best_left"),
      ]);
  }

  function addLands(count: number) {
    if (basics.length === 0)
      throw new Error("The card catalog has no basic lands for these colors");
    const spellList = [
      ...startSpells,
      ...picked.map(({ card }) => ({ card, quantity: 1 })),
    ];
    const shares = colorShares(spellList, commanders, identity);
    const sources = new Map<Color, number>();
    const addSource = (colors: readonly Color[], copies: number) => {
      for (const color of colors)
        sources.set(color, (sources.get(color) ?? 0) + copies);
    };
    let duals = 0;
    for (const { card, quantity } of startLands) {
      const colors = colorsGiven(card, identity, basics);
      addSource(colors, quantity);
      if (colors.length > 1) duals += quantity;
    }
    const ranked = bench.rankLands(shares);
    let left = count;
    // Some basics always stay, for cards that search for them and against cards that punish the rest.
    const mostNow = Math.min(
      bench.mostSpecialLands - duals,
      count - identity.length,
    );
    let added = 0;
    for (const { id, colors, sets } of ranked) {
      if (added >= mostNow) break;
      if (cents(id) > mostToSpend(money, mostNow - added) || !fitsBracket(id))
        continue;
      finalCards.set(id, 1);
      noteCard(id);
      money -= cents(id);
      addSource(colors, 1);
      reasons.set(id, [
        { kind: "land", colors },
        ...bench.generalReasons(id, sets),
      ]);
      added++;
      left--;
    }
    for (const { oracleId, quantity } of splitBasics(
      left,
      basics,
      shares,
      sources,
    )) {
      if (!start.has(oracleId)) reasons.set(oracleId, [{ kind: "basic_land" }]);
      finalCards.set(oracleId, (finalCards.get(oracleId) ?? 0) + quantity);
    }
  }
}

export const comboReason = (
  { cards: pieces, results }: WinningCombo,
  id: string,
  cards: ReadonlyMap<string, RulesCard>,
): BuildReason => ({
  kind: "combo",
  with: pieces.flatMap((each) =>
    each === id ? [] : (cards.get(each)?.name ?? []),
  ),
  result: winningResult(results) ?? "",
});

const refuse = (
  code: string,
  message: string,
  resolutions: Conflict["resolutions"],
): { ok: false; conflicts: Conflict[] } => ({
  ok: false,
  conflicts: [{ code, message, cards: [], resolutions }],
});

/** Checks every card as if it were locked. Cards that are not can simply be removed. */
function checkKept(
  { deck, constraints, limits, supply }: BuildInput,
  copies: ReadonlyMap<string, number>,
  cards: ReadonlyMap<string, RulesCard>,
): { ok: false; conflicts: Conflict[] } | undefined {
  const { conflicts } = checkBuildRequest(
    deck,
    [
      ...constraints.filter(({ kind }) => kind === "exclude"),
      ...[...copies].map(([oracleId, quantity]) => ({
        oracleId,
        kind: "require" as const,
        // A commander that is also in the main deck is one copy too many.
        quantity: quantity + (deck.commanders.includes(oracleId) ? 1 : 0),
      })),
    ],
    limits,
    cards,
    supply,
  );
  if (conflicts.length === 0) return undefined;
  const locked = new Set(
    constraints.filter(({ kind }) => kind === "require").map((c) => c.oracleId),
  );
  return {
    ok: false,
    conflicts: conflicts.map((conflict) => ({
      ...conflict,
      resolutions: [
        ...new Set(
          conflict.resolutions.map((way) =>
            (way === "remove_constraint" || way === "reduce_quantity") &&
            conflict.cards.some((id) => copies.has(id) && !locked.has(id))
              ? "remove_from_deck"
              : way,
          ),
        ),
      ],
    })),
  };
}
