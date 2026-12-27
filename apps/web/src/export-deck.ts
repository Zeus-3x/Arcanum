import {
  type BuildLimits,
  type CommanderDeck,
  THEME_IDS,
  writeCsv,
} from "@arcanum/core";
import type { Constraint, Deck } from "@arcanum/db";
import { z } from "zod";
import { buildLimits } from "./edit-deck.ts";

export const EXPORT_FORMATS = ["text", "csv", "backup"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

type ExportedDeck = Pick<
  Deck,
  | "name"
  | "content"
  | "constraints"
  | "limits"
  | "cards"
  | "printings"
  | "validation"
>;

/** Every card with its section, commanders first, then by name. */
function entries({ content, cards, printings }: ExportedDeck) {
  const nameOf = (oracleId: string) => cards.get(oracleId)?.name;
  const entry = (
    section: "Commander" | "Companion" | "Deck",
    oracleId: string,
    quantity = 1,
  ) => ({
    section,
    oracleId,
    quantity,
    name: nameOf(oracleId),
    printing: printings.get(oracleId),
  });
  return [
    ...content.commanders.map((id) => entry("Commander", id)),
    ...(content.companion ? [entry("Companion", content.companion)] : []),
    ...content.cards
      .map((card) => entry("Deck", card.oracleId, card.quantity))
      .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "en")),
  ];
}

/** A plain list with section headings, as `readDeck` and most deck sites read it. */
function toText(deck: ExportedDeck): string {
  const all = entries(deck);
  return ["Commander", "Companion", "Deck"]
    .flatMap((section) => {
      const lines = all
        .filter((entry) => entry.section === section)
        // A comment, so the gap is visible but the rest of the list still works.
        .map(({ quantity, name, oracleId, printing }) =>
          name
            ? `${quantity} ${name}${printing ? ` (${printing.setCode.toUpperCase()}) ${printing.collectorNumber}` : ""}`
            : `// ${quantity} card no longer in the catalog (${oracleId})`,
        );
      return lines.length > 0 ? [[section, ...lines].join("\n")] : [];
    })
    .join("\n\n")
    .concat("\n");
}

function toCsv(deck: ExportedDeck): string {
  const locks = new Map(
    deck.constraints.map((constraint) => [constraint.oracleId, constraint]),
  );
  const rows = entries(deck).map(
    ({ section, oracleId, quantity, name, printing }) => {
      const card = deck.cards.get(oracleId);
      return [
        String(quantity),
        name ?? "",
        section,
        card?.typeLine ?? "",
        card ? String(card.manaValue) : "",
        locks.get(oracleId)?.kind === "require" ? "yes" : "no",
        oracleId,
        printing?.setCode.toUpperCase() ?? "",
        printing?.collectorNumber ?? "",
      ];
    },
  );
  return `\uFEFF${writeCsv([["Quantity", "Name", "Section", "Type", "Mana value", "Locked", "Oracle ID", "Set", "Collector number"], ...rows])}`;
}

const BACKUP = "arcanum-deck";
const oracleId = z.uuid();
const quantity = z.int().min(1).max(99_999);
const named = { oracleId, name: z.string().optional() };
const backup = z.object({
  format: z.literal(BACKUP),
  formatVersion: z.literal(1),
  name: z.string(),
  commanders: z.array(z.object(named)).max(10),
  cards: z.array(z.object({ ...named, quantity })).max(5000),
  companion: z.object(named).nullable(),
  chosenColors: z.record(oracleId, z.enum(["W", "U", "B", "R", "G"])),
  /** Missing from older backups. */
  printings: z.record(oracleId, z.uuid()).default({}),
  /** Missing from older backups. A theme we do not know is only advice, so the deck still opens. */
  theme: z.enum(THEME_IDS).nullish().catch(null),
  limits: buildLimits.default({}),
  constraints: z
    .array(
      z.object({
        ...named,
        kind: z.enum(["require", "exclude", "prefer"]),
        quantity,
        printingId: z.uuid().nullable(),
      }),
    )
    .max(5000)
    .refine(
      (list) => new Set(list.map((item) => item.oracleId)).size === list.length,
      "A card has more than one lock",
    ),
});

/** Everything needed to recreate the deck, except its history. Names are only there for people reading it. */
function toBackup({
  name,
  content,
  constraints,
  limits,
  cards,
}: ExportedDeck): string {
  const withName = (id: string) => ({
    oracleId: id,
    name: cards.get(id)?.name,
  });
  const data: z.input<typeof backup> = {
    format: BACKUP,
    formatVersion: 1,
    name,
    commanders: content.commanders.map(withName),
    cards: content.cards.map((card) => ({
      ...withName(card.oracleId),
      quantity: card.quantity,
    })),
    companion: content.companion ? withName(content.companion) : null,
    chosenColors: { ...content.chosenColors },
    printings: { ...content.printings },
    theme: content.theme ?? null,
    limits,
    constraints: constraints.map(
      ({ oracleId: id, kind, quantity: copies, printingId }) => ({
        ...withName(id),
        kind,
        quantity: copies,
        printingId,
      }),
    ),
  };
  return `${JSON.stringify(data, null, 2)}\n`;
}

export interface Backup {
  name: string;
  content: CommanderDeck;
  constraints: Constraint[];
  limits: BuildLimits;
  /** Names from the file, to explain cards we cannot find. */
  names: Map<string, string>;
}

export const looksLikeBackup = (text: string) => /^\uFEFF?\s*\{/.test(text);

/** Reads a backup. The file is untrusted, so card IDs still need checking against the catalog. */
export function readBackup(text: string): Backup | { error: string } {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return { error: "This backup is damaged: it is not valid JSON." };
  }
  if (
    z
      .object({ format: z.literal(BACKUP), formatVersion: z.number().min(2) })
      .safeParse(json).success
  )
    return { error: "This backup was made by a newer version of Arcanum." };
  const parsed = backup.safeParse(json);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return {
      error: `This is not a deck backup we can read (${issue?.path.join(".") || "file"}: ${issue?.message}).`,
    };
  }
  const {
    name,
    commanders,
    cards,
    companion,
    chosenColors,
    printings,
    theme,
    limits,
    constraints,
  } = parsed.data;
  return {
    name,
    limits,
    content: {
      commanders: commanders.map((card) => card.oracleId),
      cards: cards.map((card) => ({
        oracleId: card.oracleId,
        quantity: card.quantity,
      })),
      companion: companion?.oracleId,
      chosenColors,
      printings,
      theme: theme ?? undefined,
    },
    constraints: constraints.map(
      ({ oracleId: id, kind, quantity: copies, printingId }) => ({
        oracleId: id,
        kind,
        quantity: copies,
        printingId,
      }),
    ),
    names: new Map(
      [
        ...commanders,
        ...cards,
        ...constraints,
        ...(companion ? [companion] : []),
      ].flatMap((card) =>
        card.name ? [[card.oracleId, card.name] as const] : [],
      ),
    ),
  };
}

const FILES: Record<
  ExportFormat,
  { write: (deck: ExportedDeck) => string; type: string; extension: string }
> = {
  text: { write: toText, type: "text/plain; charset=utf-8", extension: "txt" },
  csv: { write: toCsv, type: "text/csv; charset=utf-8", extension: "csv" },
  backup: {
    write: toBackup,
    type: "application/json; charset=utf-8",
    extension: "json",
  },
};

export function exportDeck(deck: ExportedDeck, format: ExportFormat) {
  const { write, type, extension } = FILES[format];
  // Removes characters that file systems refuse, and leading dots that would hide the file.
  const base =
    deck.name
      .replace(/[\s\p{Cc}\p{Cf}\p{Cs}\\/:*?"<>|]+/gu, " ")
      .trim()
      .replace(/^\.+/, "") || "deck";
  return { body: write(deck), type, fileName: `${base}.${extension}` };
}

/** A download header that works for names in any language. */
export function attachment(fileName: string): string {
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fileName.replace(/[^\x20-\x7e]|["\\%]/g, "_")}"; filename*=UTF-8''${encoded}`;
}
