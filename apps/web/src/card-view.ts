import { canBeCommander } from "@arcanum/core";
import type { Card, Printing } from "@arcanum/db";

/** Which version of a card is shown. */
export interface CardVersion {
  /** Its Scryfall ID. */
  id: string;
  setName: string;
  setCode: string;
  number: string;
  /** Null if TCGplayer does not sell it. */
  tcgplayerId: number | null;
}

/** What the browser needs to show a card. */
export interface CardView {
  oracleId: string;
  name: string;
  /** What shops call it: only the front, unless both halves are on one side, like Fire // Ice. */
  shopName: string;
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
  version: CardVersion | null;
  /** The player picked this version. Otherwise it is only the usual one. */
  chosen: boolean;
  /** One per printed side. */
  images: {
    normal: string | undefined;
    /** Smaller, for lists. */
    grid: string | undefined;
    /** Only the art. Name the artist or show the whole card beside it. */
    art: string | undefined;
    /** Missing for cards imported before we stored it. */
    artist: string | undefined;
  }[];
}

export function cardView(
  card: Card,
  printing: Printing | null | undefined,
  chosen = false,
): CardView {
  return {
    oracleId: card.oracleId,
    name: card.name,
    shopName:
      card.layout === "split" ? card.name : (card.faces[0]?.name ?? card.name),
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
    chosen,
    ...(printing ? versionView(printing) : { version: null, images: [] }),
  };
}

/** The parts of a card that depend on its version. */
export const versionView = (
  printing: Printing,
): Pick<CardView, "version" | "images"> & { version: CardVersion } => ({
  version: {
    id: printing.scryfallId,
    setName: printing.setName,
    setCode: printing.setCode,
    number: printing.collectorNumber,
    tcgplayerId: printing.tcgplayerId,
  },
  images: printing.images.map(({ normal, grid, art, art_crop, artist }) => ({
    normal,
    grid: grid ?? normal,
    art: art ?? art_crop,
    artist: artist || undefined,
  })),
});
