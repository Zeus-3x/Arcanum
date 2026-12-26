import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  type Color,
  normalizeCardName,
  parseDecklist,
  type RulesCard,
  validateCommanderDeck,
} from "@arcanum/core";
import { type Card, connect, findCardsByName } from "@arcanum/db";

const USAGE = `Usage: npm run check-deck -- <file> [options]

  --commander <name>       Use this card as commander. Repeat for a pair.
  --color <name>=<color>   Color chosen for a commander such as Clara Oswald: W, U, B, R or G.

The file lists one card per line, such as "1 Sol Ring". Put commanders under a "Commander" heading,
or name them with --commander.`;

async function check(): Promise<boolean> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      commander: { type: "string", multiple: true, default: [] },
      color: { type: "string", multiple: true, default: [] },
    },
  });
  const [file] = positionals;
  if (!file) {
    console.log(USAGE);
    return false;
  }
  // npm changes the working directory; INIT_CWD is where the command was typed.
  const list = parseDecklist(
    await readFile(resolve(process.env.INIT_CWD ?? ".", file), "utf8"),
  );
  const choices = values.color.map((choice) => {
    const [, name, color] = /^(.+)=([WUBRG])$/i.exec(choice) ?? [];
    if (!name || !color)
      throw new Error(
        `Cannot read --color ${choice}. Example: --color "Clara Oswald=W"`,
      );
    return { name, color: color.toUpperCase() as Color };
  });

  const db = connect();
  let found: Map<string, Card>;
  try {
    found = await findCardsByName(
      db,
      [...list.entries, ...choices]
        .map((entry) => entry.name)
        .concat(values.commander),
    );
  } finally {
    await db.$client.end();
  }
  const problems = list.unreadable.map(
    ({ line, text }) => `Line ${line}: cannot read "${text}"`,
  );
  const idOf = (name: string, where: string) => {
    const card = found.get(normalizeCardName(name));
    if (!card) problems.push(`${where}: no card named "${name}"`);
    return card?.oracleId;
  };

  const named = values.commander.flatMap(
    (name) => idOf(name, "--commander") ?? [],
  );
  const commanders = [...named];
  const cards: { oracleId: string; quantity: number }[] = [];
  let companion: string | undefined;
  let sideboard = 0;
  for (const { line, section, quantity, name } of list.entries) {
    const oracleId = idOf(name, `Line ${line}`);
    if (!oracleId) continue;
    if (section === "sideboard") sideboard += quantity;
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

  const catalog = new Map<string, RulesCard>(
    [...found.values()].map((card) => [card.oracleId, card]),
  );
  const result = validateCommanderDeck(
    { commanders, cards, companion, chosenColors },
    catalog,
  );

  console.log(
    `Commander: ${commanders.map((id) => catalog.get(id)?.name).join(" and ") || "none"}`,
  );
  console.log(
    `Color identity: ${result.colorIdentity.join("") || "colorless"}`,
  );
  if (sideboard > 0)
    console.log(
      `Ignored ${sideboard} sideboard cards. Commander has no sideboard.`,
    );
  for (const problem of problems) console.log(`- ${problem}`);
  for (const issue of result.issues)
    console.log(
      `- ${issue.message}${issue.severity === "unverified" ? " (not checked)" : ""}`,
    );

  const status =
    problems.length > 0
      ? "NOT COMPLETE: some lines were not understood"
      : result.status.toUpperCase();
  console.log(`\nResult: ${status}`);
  return problems.length === 0 && result.status === "legal";
}

try {
  if (!(await check())) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
