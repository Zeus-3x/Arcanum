import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { validateCommanderDeck } from "@arcanum/core";
import { connect, readDeck } from "@arcanum/db";

const USAGE = `Usage: npm run check-deck -- <file> [options]

  --commander <name>       Use this card as commander. Repeat for a pair.
  --color <name>=<color>   Color chosen for a commander such as Clara Oswald: W, U, B, R or G.

The file lists one card per line, such as "1 Sol Ring". Put commanders under a "Commander" heading,
or name them with --commander.`;

async function check(): Promise<boolean> {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      commander: { type: "string", multiple: true },
      color: { type: "string", multiple: true },
    },
  });
  const [file] = positionals;
  if (!file) {
    console.log(USAGE);
    return false;
  }
  // npm changes the working directory; INIT_CWD is where the command was typed.
  const text = await readFile(
    resolve(process.env.INIT_CWD ?? ".", file),
    "utf8",
  );
  const db = connect();
  try {
    const { content, cards, problems, notes, sideboardCount } = await readDeck(
      db,
      text,
      values.commander,
      values.color,
    );
    const result = validateCommanderDeck(content, cards);

    console.log(
      `Commander: ${content.commanders.map((id) => cards.get(id)?.name).join(" and ") || "none"}`,
    );
    console.log(
      `Color identity: ${result.colorIdentity.join("") || "colorless"}`,
    );
    if (sideboardCount > 0)
      console.log(
        `Ignored ${sideboardCount} sideboard cards. Commander has no sideboard.`,
      );
    for (const line of [...problems, ...notes]) console.log(`- ${line}`);
    for (const issue of result.issues)
      console.log(
        `- ${issue.message}${{ error: "", unverified: " (not checked)", warning: " (warning)" }[issue.severity]}`,
      );

    const status =
      problems.length > 0
        ? "NOT COMPLETE: some lines were not understood"
        : result.status.toUpperCase();
    console.log(`\nResult: ${status}`);
    return problems.length === 0 && result.status === "legal";
  } finally {
    await db.$client.end();
  }
}

try {
  if (!(await check())) process.exitCode = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
