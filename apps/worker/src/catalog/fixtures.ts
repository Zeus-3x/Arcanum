import { randomUUID } from "node:crypto";

/** A minimal Scryfall card object for tests. */
export function rawCard(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: randomUUID(),
    oracle_id: randomUUID(),
    name: "Test Bear",
    layout: "normal",
    mana_cost: "{1}{G}",
    cmc: 2,
    type_line: "Creature — Bear",
    oracle_text: "",
    power: "2",
    toughness: "2",
    colors: ["G"],
    color_identity: ["G"],
    keywords: [],
    legalities: { commander: "legal", oldschool: "not_legal" },
    game_changer: false,
    set: "tst",
    set_name: "Test Set",
    collector_number: randomUUID(),
    lang: "en",
    rarity: "common",
    released_at: "2026-01-01",
    finishes: ["nonfoil"],
    games: ["paper"],
    prices: { usd: "0.10", eur: null },
    image_uris: { normal: "https://cards.scryfall.io/normal/front/test.jpg" },
    ...overrides,
  };
}

export function reversibleOf(
  card: Record<string, unknown>,
): Record<string, unknown> {
  const { oracle_id, cmc, type_line, colors, image_uris, ...rest } = card;
  const side = { oracle_id, name: card.name, type_line, colors, image_uris };
  return {
    ...rest,
    id: randomUUID(),
    collector_number: randomUUID(),
    layout: "reversible_card",
    card_faces: [side, side],
  };
}
