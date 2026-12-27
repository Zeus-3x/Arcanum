import type { CardFace, cards, printings } from "@arcanum/db";
import { z } from "zod";

const face = z.object({
  oracle_id: z.uuid().optional(),
  name: z.string().min(1),
  mana_cost: z.string().default(""),
  type_line: z.string().default(""),
  oracle_text: z.string().default(""),
  colors: z.array(z.string()).optional(),
  power: z.string().optional(),
  toughness: z.string().optional(),
  loyalty: z.string().optional(),
  defense: z.string().optional(),
  image_uris: z.record(z.string(), z.string()).optional(),
  artist: z.string().optional(),
});

/** The parts of a Scryfall card object that we store. */
export const scryfallCard = face.extend({
  id: z.uuid(),
  layout: z.string().min(1),
  cmc: z.number().nonnegative().optional(),
  color_identity: z.array(z.enum(["W", "U", "B", "R", "G"])),
  keywords: z.array(z.string()),
  legalities: z.record(
    z.string(),
    z.enum(["legal", "not_legal", "banned", "restricted"]),
  ),
  game_changer: z.boolean().default(false),
  card_faces: z.array(face).optional(),
  set: z.string().min(1),
  set_name: z.string(),
  collector_number: z.string().min(1),
  lang: z.string().min(1),
  rarity: z.string(),
  released_at: z.iso.date(),
  finishes: z.array(z.string()),
  games: z.array(z.string()),
  prices: z.record(z.string(), z.string().nullable()),
  tcgplayer_id: z.int().positive().optional(),
});

type ScryfallCard = z.infer<typeof scryfallCard>;
type CardRow = Omit<typeof cards.$inferInsert, "snapshotId">;
type PrintingRow = Omit<typeof printings.$inferInsert, "snapshotId">;

const toFace = (source: z.infer<typeof face>): CardFace => ({
  name: source.name,
  manaCost: source.mana_cost,
  typeLine: source.type_line,
  oracleText: source.oracle_text,
  power: source.power,
  toughness: source.toughness,
  loyalty: source.loyalty,
  defense: source.defense,
});

function toCardRow(card: ScryfallCard, oracleId: string): CardRow {
  if (card.cmc === undefined)
    throw new Error(`${card.name} (${card.id}) has no mana value`);
  const faces = card.card_faces ?? [card];
  // Old School is the only format whose legality depends on the printing.
  const { oldschool: _, ...legalities } = card.legalities;
  if (!legalities.commander)
    throw new Error(`${card.name} (${card.id}) has no Commander legality`);
  return {
    oracleId,
    name: card.name,
    layout: card.layout,
    manaValue: card.cmc,
    typeLine: card.type_line,
    colors: card.colors ?? [
      ...new Set(faces.flatMap((side) => side.colors ?? [])),
    ],
    colorIdentity: card.color_identity,
    keywords: card.keywords,
    faces: faces.map(toFace),
    legalities,
    gameChanger: card.game_changer,
  };
}

/**
 * Splits a Scryfall card into its gameplay card and its printing.
 *
 * Reversible cards print one card on both sides and repeat its details per side. They return no
 * gameplay card, because another printing always supplies it.
 */
export function toRows(card: ScryfallCard): {
  card: CardRow | undefined;
  printing: PrintingRow;
} {
  const reversible = card.layout === "reversible_card";
  const oracleId = card.oracle_id ?? card.card_faces?.[0]?.oracle_id;
  if (!oracleId) throw new Error(`${card.name} (${card.id}) has no Oracle ID`);
  const sides = card.image_uris ? [card] : (card.card_faces ?? []);
  return {
    card: reversible ? undefined : toCardRow(card, oracleId),
    printing: {
      scryfallId: card.id,
      oracleId,
      setCode: card.set,
      setName: card.set_name,
      collectorNumber: card.collector_number,
      language: card.lang,
      rarity: card.rarity,
      releasedAt: card.released_at,
      finishes: card.finishes,
      games: card.games,
      images: sides.flatMap((side) =>
        side.image_uris
          ? [{ ...side.image_uris, artist: side.artist ?? card.artist ?? "" }]
          : [],
      ),
      prices: card.prices,
      tcgplayerId: card.tcgplayer_id ?? null,
    },
  };
}
