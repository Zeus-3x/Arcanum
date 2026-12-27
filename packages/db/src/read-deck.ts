import {
  type Color,
  type CommanderDeck,
  normalizeCardName,
  parseDecklist,
} from "@arcanum/core";
import { type Card, findCardsByName } from "./find-cards.ts";
import type { Database } from "./index.ts";

export interface ReadDeck {
  content: CommanderDeck;
  cards: Map<string, Card>;
  /** Lines and names we could not use. */
  problems: string[];
  sideboardCount: number;
}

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
  const idOf = (name: string, where: string) => {
    const card = found.get(normalizeCardName(name));
    if (!card) problems.push(`${where}: no card named "${name}"`);
    return card?.oracleId;
  };

  const named = commanderNames.flatMap(
    (name) => idOf(name, "--commander") ?? [],
  );
  const commanders = [...named];
  const cards: { oracleId: string; quantity: number }[] = [];
  let companion: string | undefined;
  let sideboardCount = 0;
  for (const { line, section, quantity, name } of list.entries) {
    const oracleId = idOf(name, `Line ${line}`);
    if (!oracleId) continue;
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
    content: { commanders, cards, companion, chosenColors },
    cards: new Map([...found.values()].map((card) => [card.oracleId, card])),
    problems,
    sideboardCount,
  };
}
