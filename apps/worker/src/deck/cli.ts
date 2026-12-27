import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { type CommanderDeck, normalizeCardName } from "@arcanum/core";
import {
  type Card,
  connect,
  createDeck,
  type Database,
  type Deck,
  DeckConflictError,
  deleteDeck,
  findCardsByName,
  listDecks,
  listVersions,
  loadDeck,
  removeConstraint,
  restoreVersion,
  saveDeck,
  setConstraints,
  undo,
  users,
} from "@arcanum/db";
import { readDeck } from "./read-list.ts";

const USAGE = `Usage: npm run deck -- <command>

  list
  create <deck> [--file <path>] [--commander <name>]... [--color <name>=<color>]
  show <deck>
  add <deck> <card> [--quantity <n>]
  remove <deck> <card> [--quantity <n>]     Removes every copy unless you give a quantity
  commander <deck> <card> [<second card>]
  lock <deck> <card> [--quantity <n>]       The deck must contain this card
  exclude <deck> <card>                     The deck must not contain this card
  unlock <deck> <card>                      Removes a lock or an exclusion
  undo <deck>
  history <deck>
  restore <deck> <version>
  delete <deck>

Put quotes around names with spaces. Decks here belong to a local user, not a real account.`;

/** Stands in for a signed-in user until there are accounts. */
const LOCAL_USER = "00000000-0000-4000-8000-000000000001";

const HINTS: Record<string, string> = {
  remove_constraint: "unlock it",
  reduce_quantity: "lock fewer copies",
  change_commander: "change the commander",
  choose_color: "choose a color",
  remove_from_deck: "remove it from the deck",
  confirm_commander_change: "use the commander command",
};

function print(deck: Deck) {
  const nameOf = (id: string) =>
    deck.cards.get(id)?.name ?? `Unknown card ${id}`;
  const kinds = new Map(
    deck.constraints.map((constraint) => [
      constraint.oracleId,
      constraint.kind,
    ]),
  );
  const mark = (id: string) =>
    kinds.get(id) === "require" ? "  [locked]" : "";
  const { commanders, cards, companion } = deck.content;
  const size =
    commanders.length + cards.reduce((sum, card) => sum + card.quantity, 0);
  console.log(`${deck.name} (version ${deck.version}, ${size} cards)`);
  console.log(
    `Commander: ${commanders.map((id) => nameOf(id) + mark(id)).join(" and ") || "none"}`,
  );
  if (companion) console.log(`Companion: ${nameOf(companion)}`);
  const lines = cards.map(({ oracleId, quantity }) => ({
    name: nameOf(oracleId),
    text: `  ${quantity} ${nameOf(oracleId)}${mark(oracleId)}`,
  }));
  for (const { text } of lines.sort((a, b) => a.name.localeCompare(b.name)))
    console.log(text);
  const excluded = deck.constraints.filter(
    (constraint) => constraint.kind === "exclude",
  );
  if (excluded.length > 0)
    console.log(
      `Excluded: ${excluded.map((constraint) => nameOf(constraint.oracleId)).join(", ")}`,
    );
  console.log(`\nStatus: ${deck.validation.status.toUpperCase()}`);
  for (const issue of deck.validation.issues) console.log(`- ${issue.message}`);
  if (deck.lockConflicts.length > 0) {
    console.log("\nThese locks can never fit a legal deck as things stand:");
    for (const { message, resolutions } of deck.lockConflicts)
      console.log(
        `- ${message}. You can ${resolutions.map((r) => HINTS[r]).join(" or ")}.`,
      );
  }
}

async function findDeck(db: Database, name: string): Promise<Deck> {
  const matches = (await listDecks(db, LOCAL_USER)).filter(
    (deck) =>
      deck.id === name || deck.name.toLowerCase() === name.toLowerCase(),
  );
  const [match, another] = matches;
  if (!match) throw new Error(`No deck named "${name}"`);
  if (another)
    throw new Error(
      `Several decks are named "${name}". Use an ID from the list command.`,
    );
  return loadDeck(db, LOCAL_USER, match.id);
}

async function findCard(db: Database, name: string): Promise<Card> {
  const card = (await findCardsByName(db, [name])).get(normalizeCardName(name));
  if (!card) throw new Error(`No card named "${name}"`);
  return card;
}

/** Changes the number of copies in the main deck. */
function withCopies(
  content: CommanderDeck,
  oracleId: string,
  change: (current: number) => number,
): CommanderDeck {
  const current =
    content.cards.find((card) => card.oracleId === oracleId)?.quantity ?? 0;
  const quantity = Math.max(0, change(current));
  const others = content.cards.filter((card) => card.oracleId !== oracleId);
  return {
    ...content,
    cards: quantity > 0 ? [...others, { oracleId, quantity }] : others,
  };
}

async function run(db: Database) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      file: { type: "string" },
      commander: { type: "string", multiple: true },
      color: { type: "string", multiple: true },
      quantity: { type: "string" },
    },
  });
  const [command, name, ...rest] = positionals;
  const argument = (index: number, what: string) => {
    const value = rest[index];
    if (!value) throw new Error(`Missing ${what}.\n\n${USAGE}`);
    return value;
  };
  const quantity =
    values.quantity === undefined ? undefined : Number(values.quantity);
  if (
    quantity !== undefined &&
    !(Number.isSafeInteger(quantity) && quantity > 0)
  )
    throw new Error("--quantity must be a whole number above zero");

  await db.insert(users).values({ id: LOCAL_USER }).onConflictDoNothing();
  if (command === "list") {
    const all = await listDecks(db, LOCAL_USER);
    for (const deck of all) console.log(`${deck.id}  ${deck.name}`);
    if (all.length === 0) console.log("No decks yet");
    return;
  }
  if (!command || !name) {
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }
  if (command === "create") {
    // npm changes the working directory; INIT_CWD is where the command was typed.
    const text = values.file
      ? await readFile(
          resolve(process.env.INIT_CWD ?? ".", values.file),
          "utf8",
        )
      : "";
    const { content, problems } = await readDeck(
      db,
      text,
      values.commander,
      values.color,
    );
    if (problems.length > 0)
      throw new Error(
        `Nothing was saved:\n${problems.map((problem) => `- ${problem}`).join("\n")}`,
      );
    return print(await createDeck(db, LOCAL_USER, name, content));
  }

  const deck = await findDeck(db, name);
  const ref = {
    ownerId: LOCAL_USER,
    deckId: deck.id,
    expectedRevision: deck.revision,
  };
  switch (command) {
    case "show":
      return print(deck);
    case "add": {
      const card = await findCard(db, argument(0, "card name"));
      const count = quantity ?? 1;
      return print(
        await saveDeck(
          db,
          ref,
          withCopies(deck.content, card.oracleId, (n) => n + count),
          { summary: `Added ${count} ${card.name}` },
        ),
      );
    }
    case "remove": {
      const card = await findCard(db, argument(0, "card name"));
      if (!deck.content.cards.some((entry) => entry.oracleId === card.oracleId))
        throw new Error(`${card.name} is not in the main deck`);
      const next = withCopies(deck.content, card.oracleId, (n) =>
        quantity === undefined ? 0 : n - quantity,
      );
      return print(
        await saveDeck(db, ref, next, {
          summary: `Removed ${quantity ?? "all"} ${card.name}`,
        }),
      );
    }
    case "commander": {
      const chosen = [await findCard(db, argument(0, "card name"))];
      if (rest[1]) chosen.push(await findCard(db, rest[1]));
      const ids = chosen.map((card) => card.oracleId);
      const next = {
        ...deck.content,
        commanders: ids,
        cards: deck.content.cards.filter(
          (card) => !ids.includes(card.oracleId),
        ),
      };
      const summary = `Commander: ${chosen.map((card) => card.name).join(" and ")}`;
      return print(
        await saveDeck(db, ref, next, { summary, changeCommander: true }),
      );
    }
    case "lock":
    case "exclude": {
      const { oracleId } = await findCard(db, argument(0, "card name"));
      const kind = command === "lock" ? "require" : "exclude";
      return print(
        await setConstraints(db, ref, [
          { oracleId, kind, ...(quantity && { quantity }) },
        ]),
      );
    }
    case "unlock": {
      const card = await findCard(db, argument(0, "card name"));
      if (
        !deck.constraints.some(
          (constraint) => constraint.oracleId === card.oracleId,
        )
      )
        throw new Error(`${card.name} is not locked or excluded`);
      return print(await removeConstraint(db, ref, card.oracleId));
    }
    case "undo":
      return print(await undo(db, ref));
    case "restore":
      return print(
        await restoreVersion(db, ref, Number(argument(0, "version number"))),
      );
    case "history":
      for (const version of await listVersions(db, LOCAL_USER, deck.id)) {
        const current = version.number === deck.version ? "  <- current" : "";
        console.log(
          `${version.number}  ${version.createdAt.toLocaleString()}  ${version.summary}${current}`,
        );
      }
      return;
    case "delete":
      await deleteDeck(db, ref);
      console.log(`Deleted ${deck.name}`);
      return;
    default:
      throw new Error(`Unknown command "${command}".\n\n${USAGE}`);
  }
}

const db = connect();
try {
  await run(db);
} catch (error) {
  if (error instanceof DeckConflictError) {
    console.error("Not saved:");
    for (const { message, resolutions } of error.conflicts)
      console.error(
        `- ${message}. You can ${resolutions.map((r) => HINTS[r]).join(" or ")}.`,
      );
  } else console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
