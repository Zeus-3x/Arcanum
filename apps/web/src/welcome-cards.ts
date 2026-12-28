import { normalizeCardName } from "@arcanum/core";
import { type Database, findCardsByName, newestPrintings } from "@arcanum/db";
import { remember } from "./candidates.ts";
import { type CardView, cardView } from "./card-view.ts";

const HERO = ["Muldrotha, the Gravetide", "Krenko, Mob Boss"];
const LEADER = "Chatterfang, Squirrel General";
/** What Arcanum really picked for a $100 token deck with this commander, and why, in December 2026. */
const PICKS: [name: string, why: string][] = [
  [
    "Second Harvest",
    "Helps with: Cards that double your tokens, Team payoffs, Token makers, Ways to win. Shares this with your commander: token synergy.",
  ],
  [
    "Chitterspitter",
    "Helps with: Team payoffs, Token makers, Ways to win. Shares this with your commander: token synergy, squirrel typal.",
  ],
  [
    "Idol of Oblivion",
    "Helps with: Team payoffs, Card draw. Shares this with your commander: token synergy.",
  ],
];

export interface WelcomeCards {
  /** Commanders to show off, the example's in front. */
  hero: CardView[];
  leader: CardView;
  picks: { card: CardView; why: string }[];
}

/** The cards on the welcome page, or undefined if the catalog lacks any of them. */
export async function loadWelcomeCards(
  db: Database,
): Promise<WelcomeCards | undefined> {
  const found = await findCardsByName(db, [
    ...HERO,
    LEADER,
    ...PICKS.map(([name]) => name),
  ]);
  const printings = await newestPrintings(db, [...found.values()]);
  const view = (name: string) => {
    const card = found.get(normalizeCardName(name));
    return card && cardView(card, printings.get(card.oracleId));
  };
  const leader = view(LEADER);
  const others = HERO.map(view).filter((card) => card !== undefined);
  const picks = PICKS.flatMap(([name, why]) => {
    const card = view(name);
    return card ? [{ card, why }] : [];
  });
  if (!leader || others.length < HERO.length || picks.length < PICKS.length)
    return undefined;
  return { hero: [...others, leader], leader, picks };
}

/** Anyone can open the welcome page, so it reads the cards once an hour at most. */
export const welcomeCards = remember(
  loadWelcomeCards,
  async () => undefined,
  60 * 60_000,
);
