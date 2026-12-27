import {
  type Color,
  type CommanderDeck,
  normalizeCardName,
  parseDecklist,
} from "@arcanum/core";
import { type Card, findCardsByName } from "./find-cards.ts";
import type { Database } from "./index.ts";
import { findPrintingsBySet } from "./printings.ts";

export interface ReadDeck {
  content: CommanderDeck;
  cards: Map<string, Card>;
  /** Lines and names we could not use. */
  problems: string[];
  /** Lines we had to interpret. Show them, so a wrong guess is noticed. */
  notes: string[];
  sideboardCount: number;
}

/**
 * Official lists add a word to some names to say which version it is: "Sol Ring Wakanda". Finds the longest card
 * name that such a name starts with. Names of one word are left out, as "Forest Bear" is not a Forest.
 */
const shorterNames = (name: string) => {
  const words = normalizeCardName(name).split(" ");
  return words.slice(2).map((_, n) => words.slice(0, -1 - n).join(" "));
};

/** Turns a plain-text list into a deck. Commanders come from the list's headings or from `commanderNames`. */
export async function readDeck(
  db: Database,
  text: string,
  commanderNames: string[] = [],
  colorChoices: string[] = [],
): Promise<ReadDeck> {
  const list = parseDecklist(text);
  const choices = colorChoices.map((choice) => {
    const [, name, color] = /^(.+)=([WUBRG])$/i.exec(choice) ?? [];
    if (!name || !color)
      throw new Error(
        `Cannot read --color ${choice}. Example: --color "Clara Oswald=W"`,
      );
    return { name, color: color.toUpperCase() as Color };
  });
  const found = await findCardsByName(db, [
    ...[...list.entries, ...choices].map((entry) => entry.name),
    ...commanderNames,
  ]);

  const problems = list.unreadable.map(
    ({ line, text: content }) => `Line ${line}: cannot read "${content}"`,
  );
  const unknown = [
    ...new Set(
      list.entries
        .map(({ name }) => name)
        .filter((name) => !found.has(normalizeCardName(name))),
    ),
  ];
  const shorter = await findCardsByName(db, unknown.flatMap(shorterNames));
  const notes: string[] = [];
  const idOf = (name: string, where: string) => {
    const card = found.get(normalizeCardName(name));
    if (card) return card.oracleId;
    const guess = shorterNames(name).find((part) => shorter.has(part));
    const meant = guess && shorter.get(guess);
    if (!meant) {
      problems.push(`${where}: no card named "${name}"`);
      return undefined;
    }
    found.set(normalizeCardName(name), meant);
    notes.push(`${where}: read "${name}" as ${meant.name}`);
    return meant.oracleId;
  };

  const named = commanderNames.flatMap(
    (name) => idOf(name, "--commander") ?? [],
  );
  const commanders = [...named];
  const cards: { oracleId: string; quantity: number }[] = [];
  const versions: { oracleId: string; set: string; number?: string }[] = [];
  let companion: string | undefined;
  let sideboardCount = 0;
  for (const entry of list.entries) {
    const { line, section, quantity, name, setCode, collectorNumber } = entry;
    const oracleId = idOf(name, `Line ${line}`);
    if (!oracleId) continue;
    if (setCode)
      versions.push({
        oracleId,
        set: setCode,
        ...(collectorNumber && { number: collectorNumber }),
      });
    if (section === "sideboard") sideboardCount += quantity;
    else if (section === "companion") companion = oracleId;
    else if (section === "commander") {
      if (!named.includes(oracleId))
        commanders.push(...Array<string>(Math.min(quantity, 3)).fill(oracleId));
    } else {
      // Sites often list the commander with the other cards, so do not count that copy twice.
      const rest = named.includes(oracleId) ? quantity - 1 : quantity;
      if (rest > 0) cards.push({ oracleId, quantity: rest });
    }
  }
  const chosenColors = Object.fromEntries(
    choices.flatMap(({ name, color }) => {
      const id = idOf(name, "--color");
      return id ? [[id, color] as const] : [];
    }),
  );
  return {
    content: {
      commanders,
      cards,
      companion,
      chosenColors,
      printings: await namedPrintings(db, versions),
    },
    cards: new Map([...found.values()].map((card) => [card.oracleId, card])),
    problems,
    notes,
    sideboardCount,
  };
}

/** The versions a list names. One that we do not know, or that could be several, is left to the player. */
async function namedPrintings(
  db: Database,
  versions: readonly { oracleId: string; set: string; number?: string }[],
): Promise<Record<string, string>> {
  const inSets = await findPrintingsBySet(db, versions);
  const chosen: Record<string, string> = {};
  for (const { oracleId, set, number } of versions) {
    const options = inSets.filter(
      (printing) =>
        printing.oracleId === oracleId &&
        printing.setCode === set &&
        (!number || printing.collectorNumber === number),
    );
    const [only] = options;
    if (only && options.length === 1) chosen[oracleId] ??= only.scryfallId;
  }
  return chosen;
}
