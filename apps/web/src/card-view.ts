import { canBeCommander } from "@arcanum/core";
import type { Card, Printing } from "@arcanum/db";

/** What the browser needs to show a card. */
export interface CardView {
  oracleId: string;
  name: string;
  manaValue: number;
  typeLine: string;
  colorIdentity: string[];
  faces: {
    name: string;
    manaCost: string;
    typeLine: string;
    oracleText: string;
    stats: string;
  }[];
  commanderLegality: string;
  gameChanger: boolean;
  /** Set only while the card is not out yet. */
  releasesOn: string | null;
  /** Can lead a deck alone, or beside another commander as a Background. */
  canLead: boolean;
  canBeCompanion: boolean;
  /** One per printed side. */
  images: { small: string | undefined; normal: string | undefined }[];
}

export function cardView(
  card: Card,
  printing: Printing | null | undefined,
): CardView {
  return {
    oracleId: card.oracleId,
    name: card.name,
    manaValue: card.manaValue,
    typeLine: card.typeLine,
    colorIdentity: card.colorIdentity,
    faces: card.faces.map(
      ({
        name,
        manaCost,
        typeLine,
        oracleText,
        power,
        toughness,
        loyalty,
        defense,
      }) => ({
        name,
        manaCost,
        typeLine,
        oracleText,
        stats:
          power !== undefined
            ? `${power}/${toughness}`
            : loyalty !== undefined
              ? `Loyalty ${loyalty}`
              : defense !== undefined
                ? `Defense ${defense}`
                : "",
      }),
    ),
    commanderLegality: card.legalities.commander ?? "not_legal",
    gameChanger: card.gameChanger,
    releasesOn:
      card.releasedAt && card.releasedAt > new Date().toISOString().slice(0, 10)
        ? card.releasedAt
        : null,
    canLead:
      canBeCommander(card) ||
      /^Legendary Enchantment — .*\bBackground\b/.test(card.typeLine),
    canBeCompanion: card.keywords.includes("Companion"),
    images:
      printing?.images.map(({ small, normal }) => ({ small, normal })) ?? [],
  };
}
