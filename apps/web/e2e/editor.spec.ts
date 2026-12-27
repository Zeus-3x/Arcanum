import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

const LIST = "Commander\n1 Goblin Boss\n\nDeck\n1 Ring\n98 Mountain";

const deck = (page: Page) =>
  page.getByRole("region", { name: "Deck", exact: true });
const search = (page: Page) => page.getByRole("region", { name: "Find cards" });
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const status = (page: Page) =>
  page.getByRole("status", { name: "Deck status" });
const alert = (page: Page) => page.locator(".editor .alerts");

/** Phones show one side at a time. */
async function look(page: Page, at: "Find cards" | "Deck") {
  const toggle = page.locator(".switch").getByRole("button", { name: at });
  if (await toggle.isVisible()) await toggle.click();
}

async function create(page: Page, list = "") {
  await page.goto("/");
  await page.getByLabel("Deck name").fill(test.info().title);
  await page.getByLabel("Paste a decklist").fill(list);
  await button(page, "Create deck").click();
  await expect(page).toHaveURL(/\/decks\//);
}

test("build a deck from nothing", async ({ page }) => {
  await create(page);
  await expect(search(page).getByRole("listitem")).toHaveCount(3);
  await button(page, "Make Goblin Boss the commander").click();
  await expect(status(page)).toContainText("1 / 100");
  // Now it offers cards in the commander's colors.
  await page.getByLabel("Type").fill("instant");
  await expect(search(page).getByRole("listitem")).toHaveCount(1);
  await button(page, "Add Bolt").click();
  await expect(status(page)).toContainText("2 / 100");
  await look(page, "Deck");
  await expect(
    deck(page).getByRole("heading", { name: "Instants 1" }),
  ).toBeVisible();
  await button(page, "Undo").click();
  await expect(status(page)).toContainText("1 / 100");
  await page.reload();
  await expect(status(page)).toContainText("1 / 100");
});

test("locks survive edits and undo", async ({ page }) => {
  await create(page, LIST);
  await expect(status(page)).toContainText("Legal deck");
  await button(page, "Lock Ring").click();
  await button(page, "Remove one Ring").click();
  await expect(alert(page)).toContainText("Ring is locked");
  await expect(status(page)).toContainText("100 / 100");
  await button(page, "Unlock Ring").click();
  await button(page, "Remove one Ring").click();
  await expect(status(page)).toContainText("99 / 100");
  await expect(status(page)).toContainText("Not legal yet");
  await expect(alert(page)).toBeEmpty();
});

test("fast clicks all count", async ({ page }) => {
  await create(page, LIST);
  const remove = button(page, "Remove one Mountain");
  for (let n = 0; n < 8; n++) await remove.click();
  await expect(status(page)).toContainText("92 / 100");
  await expect(status(page)).toContainText("Saved");
  await expect(alert(page)).toBeEmpty();
});

test("excluded cards stay out until allowed", async ({ page }) => {
  await create(page, LIST);
  await look(page, "Find cards");
  await page.getByLabel("Card name").fill("bolt");
  await button(page, "Exclude Bolt").click();
  await button(page, "Allow Bolt again").first().click();
  await expect(button(page, "Add Bolt")).toBeVisible();
});

test("replacing a commander asks first and rechecks colors", async ({
  page,
}) => {
  await create(page, LIST);
  await look(page, "Find cards");
  await page.getByLabel("Only cards in my colors").uncheck();
  await page.getByLabel("Card name").fill("pixie");
  await button(page, "Make Pixie Queen the commander").click();
  await expect(
    page.getByRole("region", { name: "Change commander" }),
  ).toContainText("Goblin Boss leads this deck");
  await button(page, "Replace").click();
  await expect(status(page)).toContainText("Not legal yet");
  await look(page, "Deck");
  await expect(deck(page)).toContainText(
    "Mountain needs R, but the commander allows U",
  );
});

test("two tabs cannot overwrite each other", async ({ page, context }) => {
  await create(page, LIST);
  const other = await context.newPage();
  await other.goto(page.url());
  await button(page, "Remove one Ring").click();
  await expect(status(page)).toContainText("99 / 100");
  await button(other, "Remove one Mountain").click();
  await expect(alert(other)).toContainText("changed somewhere else");
  await expect(status(other)).toContainText("99 / 100");
  await button(other, "Remove one Mountain").click();
  await expect(status(other)).toContainText("98 / 100");
});

test("a bad list is explained and kept for fixing", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Deck name").fill("Typos");
  await page.getByLabel("Paste a decklist").fill("1 Rign\nBolt");
  await button(page, "Create deck").click();
  await expect(page.locator(".new-deck .alerts")).toContainText(
    'Line 1: no card named "Rign"',
  );
  await expect(page.getByLabel("Paste a decklist")).toHaveValue("1 Rign\nBolt");
  await expect(page.getByLabel("Deck name")).toHaveValue("Typos");
});

test("search shows more results and card details", async ({ page }) => {
  await create(page, LIST);
  await look(page, "Find cards");
  await page.getByLabel("Card name").fill("relic");
  await expect(search(page)).toContainText("70 cards");
  await expect(search(page).getByRole("listitem")).toHaveCount(60);
  await button(page, "Show more").click();
  await expect(search(page).getByRole("listitem")).toHaveCount(70);
  await page.getByLabel("Card name").fill("ring");
  await expect(search(page).getByRole("listitem")).toHaveCount(1);
  await search(page).getByRole("button", { name: /^Ring/ }).click();
  const details = page.getByRole("complementary", { name: "Card details" });
  await expect(details).toContainText("Add two mana.");
  await details.getByText("Rulings (1)").click();
  await expect(details.getByText("The ring is round.")).toBeVisible();
  await expect(details).toContainText("Wizards of the Coast, 2020-01-02");
  await page.getByLabel("Card name").fill("bolt");
  await search(page).getByRole("button", { name: /^Bolt/ }).click();
  await expect(details).toContainText("No rulings");
});

test("rename, restore and delete", async ({ page }) => {
  await create(page, LIST);
  const name = `Renamed on ${test.info().project.name}`;
  await button(page, "Remove one Ring").click();
  await page.getByText("History", { exact: true }).click();
  await button(page, "Go to version 1").click();
  await expect(status(page)).toContainText("100 / 100");
  await page.getByText("Rename or delete").click();
  await page.getByLabel("Deck name").fill(name);
  await button(page, "Rename").click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await page.goto("/");
  await page.getByRole("link", { name }).click();
  await page.getByText("Rename or delete").click();
  await button(page, "Delete deck").click();
  await button(page, "Delete for good").click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("link", { name })).toHaveCount(0);
});

test("pages fit the screen", async ({ page }) => {
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
  await create(page, LIST);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await look(page, "Find cards");
  await expect(search(page).getByRole("listitem").first()).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test("a backup restores the deck with its locks", async ({ page }) => {
  await create(page, LIST);
  await button(page, "Lock Ring").click();
  await expect(button(page, "Unlock Ring")).toBeVisible();
  await page.getByText("Export", { exact: true }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Full backup" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`${test.info().title}.json`);

  await page.goto("/");
  await page.getByLabel("Deck name").fill("Restored");
  await page.getByLabel("Or open a list or backup file").setInputFiles({
    name: "deck.json",
    mimeType: "application/json",
    buffer: await readFile(await download.path()),
  });
  await button(page, "Create deck").click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Restored" }),
  ).toBeVisible();
  await expect(status(page)).toContainText("Legal deck");
  await expect(button(page, "Unlock Ring")).toBeVisible();
});

test("copy as text", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await create(page, LIST);
  await page.getByText("Export", { exact: true }).click();
  await button(page, "Copy as text").click();
  await expect(page.getByText("Copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "Commander\n1 Goblin Boss\n\nDeck\n98 Mountain\n1 Ring\n",
  );
});

test("upcoming cards can be planned for, and say when they come out", async ({
  page,
}) => {
  await create(page, LIST);
  await look(page, "Find cards");
  await page.getByLabel("Card name").fill("future");
  await expect(search(page)).toContainText("0 cards");
  await page.getByLabel("Include cards that are not out yet").check();
  await expect(search(page).getByRole("listitem")).toContainText(
    "Not out until 2999-01-01",
  );
  await button(page, "Add Future Relic").click();
  await look(page, "Deck");
  await page.getByText("things to fix").click();
  await expect(deck(page)).toContainText(
    "Future Relic is not legal in Commander yet. It comes out on 2999-01-01",
  );
});

test("a companion stays outside the 100 cards", async ({ page }) => {
  await create(page, LIST);
  await look(page, "Find cards");
  await page.getByLabel("Card name").fill("otter");
  await button(page, "Make Loyal Otter the companion").click();
  await expect(status(page)).toContainText("100 / 100");
  await expect(status(page)).toContainText("Needs a manual check");
  await look(page, "Deck");
  await expect(
    deck(page).getByRole("heading", { name: "Companion" }),
  ).toBeVisible();
  await button(page, "Remove companion Loyal Otter").click();
  await expect(status(page)).toContainText("Legal deck");
});

test("the mana report follows the deck", async ({ page }) => {
  await create(page, LIST.replace("98 Mountain", "38 Mountain\n60 Bolt"));
  await look(page, "Deck");
  const report = deck(page).locator(".mana-report");
  await report.getByText("Mana: 38 lands, average cost 1.0").click();
  await expect(report.getByRole("row", { name: "1 62" })).toBeVisible();
  await expect(report).toContainText("Red: 38 lands");
  await expect(report).toContainText("On target. Hardest card: Bolt, 100%");
  await expect(report).toContainText("Turn 4: 76%");
  await button(page, "Remove one Mountain").click();
  await expect(report).toContainText("Mana: 37 lands");
  await expect(report).toContainText("Odds appear once the deck has 100 cards");
});

test("the role report counts cards and suggests lands", async ({ page }) => {
  await create(
    page,
    LIST.replace("98 Mountain", "37 Mountain\n60 Bolt\n1 Relic 00"),
  );
  await look(page, "Deck");
  const report = deck(page).locator(".role-report");
  await report.getByText("What your cards do").click();
  await expect(report).toContainText("Lands: 37 High: suggested 31 to 34");
  await expect(report).toContainText("Single removal: 60 High: aim for");
  await expect(report).toContainText("Board wipes: 0 Low: aim for about 6");
  await report.getByText("Ramp: 1").click();
  await expect(report.getByText("Ring", { exact: true })).toBeVisible();
  await expect(report).toContainText(
    "Not known yet for: Goblin Boss, Relic 00",
  );
  await button(page, "Remove one Bolt").click();
  await expect(report).toContainText("Single removal: 59 aim for");
  await expect(report).not.toContainText("suggested");
});

test("a theme changes the goals, and undo brings the old one back", async ({
  page,
}) => {
  await create(page, LIST.replace("98 Mountain", "38 Mountain\n60 Bolt"));
  await look(page, "Deck");
  const report = deck(page).locator(".role-report");
  const theme = report.getByLabel("Deck theme");
  await report.getByText("What your cards do").click();
  await expect(report).toContainText("Board wipes: 0 Low: aim for about 6");
  await theme.selectOption("Spellslinger");
  await expect(report).toContainText(
    "Instants and sorceries: 60 High: aim for about 34",
  );
  await expect(report).toContainText("Board wipes: 0 Low: aim for about 4");
  await expect(report).toContainText("leans heavily on your commander");
  await page.reload();
  await report.getByText("What your cards do").click();
  await expect(theme).toHaveValue("spellslinger");
  await theme.selectOption("Typal (one creature type)");
  await expect(report).toContainText("Creatures of your main type (Goblin): 1");
  await button(page, "Undo").click();
  await expect(theme).toHaveValue("spellslinger");
  await theme.selectOption("No theme");
  await expect(report).toContainText("Board wipes: 0 Low: aim for about 6");
});

test("the problem list names weak spots once the deck is full", async ({
  page,
}) => {
  await create(page, LIST.replace("98 Mountain", "20 Mountain\n78 Bolt"));
  await look(page, "Deck");
  const problems = page.getByRole("region", { name: "Worth a look" });
  await expect(problems).toContainText("Too few lands for these costs: 20");
  await expect(problems).toContainText("Little card draw: 0");
  await expect(problems).toContainText("Few ways to win: 0 cards");
  await expect(problems).not.toContainText("Few answers");
  await button(page, "Remove one Bolt").click();
  await expect(problems).toBeHidden();
});

test("building limits are saved, and say when nothing can fit", async ({
  page,
}) => {
  await create(page, LIST);
  await look(page, "Deck");
  const limits = deck(page).locator(".limits");
  await limits.getByText("Build this deck").click();
  await expect(limits).toContainText("fit together");
  await button(page, "Lock Ring").click();
  await expect(button(page, "Unlock Ring")).toBeVisible();
  await limits.getByLabel("Budget for new cards (US$)").fill("10");
  await limits.getByLabel("Budget for new cards (US$)").press("Enter");
  await expect(limits).toContainText(
    "cost about $14.50 to buy, over your budget of $10.00. The most expensive is Ring. You can raise the budget or unlock a card or change the commander.",
  );
  await limits.getByLabel("Highest bracket").selectOption("3: Clash");
  await limits.getByLabel("Build only from my collection").check();
  await expect(limits).toContainText("import your collection");
  await expect(status(page)).toContainText("Saved");
  await page.reload();
  await limits.getByText("Build this deck").click();
  await expect(limits.getByLabel("Budget for new cards (US$)")).toHaveValue(
    "10",
  );
  await expect(limits.getByLabel("Highest bracket")).toHaveValue("3");
  await limits.getByLabel("Build only from my collection").uncheck();
  await limits.getByLabel("Budget for new cards (US$)").fill("20");
  await limits.getByLabel("Budget for new cards (US$)").press("Enter");
  await expect(limits).toContainText("fit together");
});

test("building fills the deck around locks, and can be undone", async ({
  page,
}) => {
  await create(page, "Commander\n1 Goblin Boss\n\nDeck\n1 Ring");
  await look(page, "Deck");
  await button(page, "Lock Ring").click();
  await expect(button(page, "Unlock Ring")).toBeVisible();
  await deck(page).getByText("Build this deck").click();
  await button(page, "Fill the empty slots").click();
  await expect(page.getByText("Built the deck: added 98 cards")).toBeAttached();
  await expect(deck(page)).toContainText("Bolt");
  await expect(button(page, "Unlock Ring")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Worth a look" }),
  ).toBeVisible();
  await deck(page).getByRole("button", { name: "Bolt", exact: true }).click();
  const why = page.getByRole("region", { name: "Why Arcanum added it" });
  await expect(why).toContainText("Single removal: the deck had 0");
  // On a wide screen the panel sits beside the deck and has no close button.
  const close = page.getByRole("button", { name: "Close", exact: true });
  if (await close.isVisible()) await close.click();
  // It is full now, so building again only says so.
  await button(page, "Fill the empty slots").click();
  await expect(page.getByRole("alert").first()).toContainText("already full");
  await button(page, "Undo").click();
  await expect(deck(page)).not.toContainText("Bolt");
});

test("build step by step: pick, turn down, skip, undo and finish", async ({
  page,
}) => {
  await create(page, "Commander\n1 Goblin Boss");
  await look(page, "Deck");
  await button(page, "Guide me").click();
  const guide = page.getByRole("region", { name: "Build step by step" });
  const step = guide.getByRole("heading", { level: 3 });
  const pick = guide.getByRole("button", { name: /^Pick / });
  const nameOfFirst = async () =>
    (await pick.first().getAttribute("aria-label"))?.slice("Pick ".length) ??
    "";
  await expect(step).toContainText(": 0 of about");
  const before = await step.innerText();

  const picked = await nameOfFirst();
  await pick.first().click();
  await expect(button(page, `Remove one ${picked}`)).toBeAttached();
  await expect(step).not.toHaveText(before);
  await expect(step).toBeFocused();
  await button(page, "Undo").click();
  await expect(step).toHaveText(before);
  await expect(button(page, `Pick ${picked}`)).toBeVisible();

  await button(page, `Do not offer ${picked} again`).click();
  await expect(button(page, `Allow ${picked} again`)).toBeAttached();
  await expect(button(page, `Pick ${picked}`)).toHaveCount(0);

  const skipped = (await step.innerText()).split(":")[0] ?? "";
  await button(page, "Skip this step").click();
  await expect(step).not.toContainText(skipped);
  await expect(guide.getByText("skipped")).toHaveCount(1);

  await button(page, "Finish the deck for me").click();
  await expect(status(page)).toContainText("Legal deck");
  await expect(guide).toHaveCount(0);
  await expect(button(page, `Remove one ${picked}`)).toHaveCount(0);
});

test("replace a card with a suggestion", async ({ page }) => {
  await create(page, "Commander\n1 Goblin Boss\n\nDeck\n1 Relic 00");
  await look(page, "Deck");
  const name = (card: string) =>
    deck(page).getByRole("button", { name: card, exact: true });
  await name("Relic 00").click();
  await button(page, "Find replacements").click();
  const swaps = page.getByRole("region", { name: "Replacements" });
  await expect(swaps.getByRole("listitem")).toHaveCount(5);
  await expect(swaps).toContainText("About $12.50.");
  await button(page, "Swap Relic 00 for Ring").click();
  await expect(name("Ring")).toBeAttached();
  await expect(name("Relic 00")).toHaveCount(0);
  // The panel now shows the new card, ready for another try.
  await expect(
    page.getByRole("complementary", { name: "Card details" }),
  ).toContainText("Add two mana.");
  await expect(button(page, "Find replacements")).toBeVisible();
});

test("find the weakest card and swap it", async ({ page }) => {
  await create(
    page,
    "Commander\n1 Goblin Boss\n\nDeck\n1 Relic 00\n1 Relic 01\n97 Mountain",
  );
  await look(page, "Deck");
  await button(page, "Lock Relic 01").click();
  await expect(button(page, "Unlock Relic 01")).toBeVisible();
  await button(page, "Find the weakest cards").click();
  const weak = page.getByRole("region", { name: "Replace first" });
  await expect(weak.getByRole("listitem")).toHaveCount(1);
  await expect(weak).toContainText("Fills none of the deck's goals");
  await expect(weak).toContainText("No theme chosen.");
  const swap = weak.getByRole("button", { name: /^Swap Relic 00 for / });
  const next = (await swap.getAttribute("aria-label"))?.split(" for ")[1] ?? "";
  await swap.click();
  await expect(
    deck(page).getByRole("button", { name: `Remove one ${next}` }),
  ).toBeAttached();
  // It looks again by itself. The locked card is never listed.
  await expect(weak).toContainText("No card stands out");
});
