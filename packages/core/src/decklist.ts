export type DecklistSection = "commander" | "deck" | "companion" | "sideboard";

export interface DecklistEntry {
  line: number;
  section: DecklistSection;
  quantity: number;
  name: string;
  setCode?: string;
  collectorNumber?: string;
  finish?: "foil" | "etched";
}

export interface Decklist {
  entries: DecklistEntry[];
  /** Lines we could not read. Never dropped silently. */
  unreadable: { line: number; text: string }[];
}

const SECTIONS: Record<string, DecklistSection> = {
  commander: "commander",
  commanders: "commander",
  deck: "deck",
  main: "deck",
  mainboard: "deck",
  companion: "companion",
  sideboard: "sideboard",
};

// Quantity, name, then optionally a set code, collector number and finish: 1x Sol Ring (CMM) 396 *F*
const CARD =
  /^(\d+)x?\s+(.+?)(?:\s+\(([A-Z0-9]{2,6}|[a-z0-9]{2,6})\)(?:\s+(\S+))?)?(?:\s+\*([A-Z]+)\*)?$/;

/** Reads the plain-text format most deck sites export. Card names are not checked here. */
export function parseDecklist(text: string): Decklist {
  const result: Decklist = { entries: [], unreadable: [] };
  let section: DecklistSection = "deck";
  for (const [index, raw] of text.split(/\r\n|\r|\n/).entries()) {
    const content = raw.replace(/^\uFEFF/, "").trim();
    if (!content || content.startsWith("//") || content.startsWith("#"))
      continue;
    const line = index + 1;
    const heading =
      SECTIONS[content.replace(/\s*(\(\d+\))?:?$/, "").toLowerCase()];
    if (heading) {
      section = heading;
      continue;
    }
    const [, quantity, name, setCode, collectorNumber, finish] =
      CARD.exec(content) ?? [];
    if (!quantity || !name || !Number.isSafeInteger(Number(quantity))) {
      result.unreadable.push({ line, text: content });
      continue;
    }
    result.entries.push({
      line,
      section,
      quantity: Number(quantity),
      name,
      ...(setCode && { setCode: setCode.toLowerCase() }),
      ...(collectorNumber && { collectorNumber }),
      ...(finish === "F" && { finish: "foil" as const }),
      ...(finish === "E" && { finish: "etched" as const }),
    });
  }
  return result;
}

/** Makes names comparable: case, spacing, apostrophes and "/" or "//" between faces. */
export function normalizeCardName(name: string): string {
  return name
    .normalize("NFC")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s*\/{1,2}\s*/g, " // ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}
