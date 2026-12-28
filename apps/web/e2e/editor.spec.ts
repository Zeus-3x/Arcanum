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

type Place = "Deck" | "Add cards" | "Guide" | "Improve" | "Stats" | "More";
/** On a wide screen the deck is always in sight, so it has no button. */
async function look(page: Page, at: Place) {
  const places = page.getByRole("navigation", { name: "Deck tools" });
  // The deck may still be opening.
  await expect(page.locator(".editor")).toBeVisible();
  const close = button(page, "Close");
  if (await close.isVisible()) await close.click();
  const place = places.getByRole("button", { name: at, exact: true });
  if (!(await place.isVisible())) return;
  await place.click();
  await expect(place).toHaveAttribute("aria-current", "page");
}
const details = (page: Page) =>
  page.getByRole("complementary", { name: "Card details" });
/** Opens a card of the deck, where it can be locked, removed and replaced. */
async function open(page: Page, name: string) {
  await look(page, "Deck");
  await deck(page).getByRole("button", { name, exact: true }).click();
  await expect(details(page)).toContainText(name);
}

async function create(page: Page, list = "") {
  await page.goto("/new?from=list");
  await page.getByLabel("Deck name").fill(test.info().title);
  await page.getByLabel("Paste a decklist").fill(list);
  await button(page, "Create deck").click();
  await expect(page).toHaveURL(/\/decks\//);
}

test("build a deck from nothing", async ({ page }) => {
  await create(page);
  await expect(search(page).getByRole("listitem")).toHaveCount(5);
  await button(page, "Make Goblin Boss the commander").click();
  await expect(status(page)).toContainText("1 / 100");
  // Now it offers cards in the commander's colors.
  await page.getByText("More filters").click();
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
  await open(page, "Ring");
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
  await open(page, "Mountain");
  const remove = button(page, "Remove one Mountain");
  for (let n = 0; n < 8; n++) await remove.click();
  await expect(status(page)).toContainText("92 / 100");
  await expect(status(page)).toContainText("Saved");
  await expect(alert(page)).toBeEmpty();
});

test("excluded cards stay out until allowed", async ({ page }) => {
  await create(page, LIST);
  await look(page, "Add cards");
  await page.getByLabel("Card name").fill("bolt");
  await search(page).getByRole("button", { name: "Bolt", exact: true }).click();
  await button(page, "Exclude Bolt").click();
  await button(page, "Close").click();
  await button(page, "Allow Bolt again").click();
  await expect(button(page, "Add Bolt")).toBeVisible();
});

test("replacing a commander asks first and rechecks colors", async ({
  page,
}) => {
  await create(page, LIST);
  await look(page, "Add cards");
  await page.getByLabel("Only cards in my colors").uncheck();
  await page.getByLabel("Card name").fill("pixie");
  await search(page)
    .getByRole("button", { name: "Pixie Queen", exact: true })
    .click();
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
  await open(page, "Ring");
  await button(page, "Remove one Ring").click();
  await expect(status(page)).toContainText("99 / 100");
  await open(other, "Mountain");
  await button(other, "Remove one Mountain").click();
  await expect(alert(other)).toContainText("changed somewhere else");
  await expect(status(other)).toContainText("99 / 100");
  await button(other, "Remove one Mountain").click();
  await expect(status(other)).toContainText("98 / 100");
});

test("a bad list is explained and kept for fixing", async ({ page }) => {
  await page.goto("/new?from=list");
  await page.getByLabel("Deck name").fill("Typos");
  await page.getByLabel("Paste a decklist").fill("1 Rign\nBolt");
  await button(page, "Create deck").click();
  await expect(page.locator(".new-deck .alerts")).toContainText(
    'Line 1: no card named "Rign"',
  );
  await expect(page.getByLabel("Paste a decklist")).toHaveValue("1 Rign\nBolt");
  await expect(page.getByLabel("Deck name")).toHaveValue("Typos");
});

test("a list may name the version of a card", async ({ page }) => {
  await page.goto("/new?from=list");
  await page.getByLabel("Paste a decklist").fill(`${LIST}\n1 Relic 01 Wakanda`);
  await button(page, "Create deck").click();
  await expect(
    page.getByText('Line 7: read "Relic 01 Wakanda" as Relic 01'),
  ).toBeVisible();
  await page.getByRole("link", { name: "Open the deck" }).click();
  await look(page, "Deck");
  await expect(deck(page)).toContainText("Relic 01");
});

test("any card can be shown in another version", async ({ page }) => {
  await create(page, LIST);
  await open(page, "Ring");
  await expect(details(page)).toContainText("$12.50");
  await details(page).getByText("Version: Test").click();
  await details(page).getByRole("button", { name: "Set OLD 7" }).click();
  await expect(details(page)).toContainText("Version: Set OLD 7");
  await expect(details(page).locator(".price")).toHaveText("$30.00");
  await page.reload();
  await open(page, "Ring");
  await expect(details(page)).toContainText("Version: Set OLD 7");
  await button(page, "Undo").click();
  await expect(details(page)).toContainText("Version: Test");

  // It can be picked before adding the card, too.
  await button(page, "Remove one Ring").click();
  await expect(
    details(page).getByRole("button", { name: "Add Ring" }),
  ).toBeVisible();
  await button(page, "Close").click();
  await look(page, "Add cards");
  await search(page).getByLabel("Card name").fill("Ring");
  await search(page).getByRole("button", { name: "Ring", exact: true }).click();
  await details(page).getByText("Version: Test").click();
  await details(page).getByRole("button", { name: "Set OLD 7" }).click();
  await details(page).getByRole("button", { name: "Add Ring" }).click();
  await expect(details(page)).toContainText("1 in deck");
  await expect(details(page)).toContainText("Version: Set OLD 7");
});

test("search shows more results and card details", async ({ page }) => {
  await create(page, LIST);
  await look(page, "Add cards");
  await page.getByLabel("Card name").fill("relic");
  await expect(search(page)).toContainText("70 cards");
  await expect(search(page).getByRole("listitem")).toHaveCount(60);
  await button(page, "Show more").click();
  await expect(search(page).getByRole("listitem")).toHaveCount(70);
  await page.getByLabel("Card name").fill("ring");
  await expect(search(page).getByRole("listitem")).toHaveCount(1);
  await search(page).getByRole("button", { name: /^Ring/ }).click();
  await expect(details(page)).toContainText("Add two mana.");
  await details(page).getByText("Rulings (1)").click();
  await expect(details(page).getByText("The ring is round.")).toBeVisible();
  await expect(details(page)).toContainText("Wizards of the Coast, 2020-01-02");
  await button(page, "Close").click();
  await page.getByLabel("Card name").fill("bolt");
  await search(page).getByRole("button", { name: /^Bolt/ }).click();
  await expect(details(page)).toContainText("No rulings");
});

test("rename, restore and delete", async ({ page }) => {
  await create(page, LIST);
  const name = `Renamed on ${test.info().project.name}`;
  await open(page, "Ring");
  await button(page, "Remove one Ring").click();
  await look(page, "More");
  await page.getByText("History", { exact: true }).click();
  await button(page, "Go to version 1").click();
  await expect(status(page)).toContainText("100 / 100");
  await page.getByText("Rename or delete").click();
  await page.getByLabel("Deck name").fill(name);
  await button(page, "Rename").click();
  await look(page, "Deck");
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await page.goto("/");
  await page.getByRole("link", { name }).click();
  await look(page, "More");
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
  for (const path of [
    "/",
    "/new",
    "/new?from=help",
    "/new?from=list",
    "/collection",
  ]) {
    await page.goto(path);
    expect(await overflow()).toBeLessThanOrEqual(0);
  }
  await create(page, LIST);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await look(page, "Add cards");
  await expect(search(page).getByRole("listitem").first()).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
  for (const place of ["Improve", "Stats", "More"] as const) {
    await look(page, place);
    expect(await overflow()).toBeLessThanOrEqual(0);
  }
  await open(page, "Ring");
  expect(await overflow()).toBeLessThanOrEqual(0);
});

test("the main links fit on the narrowest phones", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  await page.goto("/new");
  const links = page.getByRole("navigation", { name: "Main" }).locator("a");
  await expect(links).toHaveCount(3);
  for (const link of await links.all()) {
    expect(
      await link.evaluate((element) => {
        const text = document.createRange();
        text.selectNodeContents(element);
        const inside = text.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return (
          inside.left >= box.left &&
          inside.right <= box.right &&
          box.right <= window.innerWidth
        );
      }),
    ).toBe(true);
  }
});

test("a backup restores the deck with its locks", async ({ page }) => {
  await create(page, LIST);
  await open(page, "Ring");
  await button(page, "Lock Ring").click();
  await expect(button(page, "Unlock Ring")).toBeVisible();
  await look(page, "More");
  await page.getByText("Export", { exact: true }).click();
  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Full backup" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(`${test.info().title}.json`);

  await page.goto("/new?from=list");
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
  await open(page, "Ring");
  await expect(button(page, "Unlock Ring")).toBeVisible();
});

test("copy as text", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await create(page, LIST);
  await look(page, "More");
  await page.getByText("Export", { exact: true }).click();
  await button(page, "Copy as text").click();
  await expect(page.getByText("Copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "Commander\n1 Goblin Boss\n\nDeck\n98 Mountain\n1 Ring\n",
  );
});

test("cards can be bought on TCGplayer", async ({ page }) => {
  await create(page, LIST);
  await look(page, "Deck");
  await page.getByText("Buy this deck", { exact: true }).click();
  await expect(page.getByText("2 cards, not counting basic")).toBeVisible();
  // Only the link is checked, so tests never visit the shop.
  const list = await page
    .getByRole("link", { name: "Buy on TCGplayer (new tab)" })
    .getAttribute("href");
  expect(new URL(list ?? "").searchParams.get("c")).toBe("1-33||1-11");
  await open(page, "Ring");
  const one = page.getByRole("link", {
    name: "Buy on TCGplayer: Ring (new tab)",
  });
  await expect(one).toHaveAttribute(
    "href",
    /tcgplayer\.com\/search\/.*q=Ring$/,
  );
  // A picked version is bought exactly.
  await details(page).getByText("Version: Test").click();
  await details(page).getByRole("button", { name: "Set OLD 7" }).click();
  await expect(one).toHaveAttribute("href", /tcgplayer\.com\/product\/22$/);
  await button(page, "Close").click();
  await expect(
    page.getByRole("link", { name: "Buy on TCGplayer (new tab)" }),
  ).toHaveAttribute("href", /c=1-33\|\|1-22$/);
});

test("upcoming cards can be planned for, and say when they come out", async ({
  page,
}) => {
  await create(page, LIST);
  await look(page, "Add cards");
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
  await look(page, "Add cards");
  await page.getByLabel("Card name").fill("otter");
  await search(page)
    .getByRole("button", { name: "Loyal Otter", exact: true })
    .click();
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
  await look(page, "Stats");
  const report = page.locator(".mana-report");
  await expect(report).toContainText("Mana: 38 lands, average cost 1.0");
  await expect(report.getByRole("row", { name: "1 62" })).toBeVisible();
  await expect(report).toContainText("Red: 38 lands");
  await expect(report).toContainText("On target. Hardest card: Bolt, 100%");
  await expect(report).toContainText("Turn 4: 76%");
  await open(page, "Mountain");
  await button(page, "Remove one Mountain").click();
  await look(page, "Stats");
  await expect(report).toContainText("Mana: 37 lands");
  await expect(report).toContainText("Odds appear once the deck has 100 cards");
});

test("the role report counts cards and suggests lands", async ({ page }) => {
  await create(
    page,
    LIST.replace("98 Mountain", "37 Mountain\n60 Bolt\n1 Relic 00"),
  );
  await look(page, "Stats");
  const report = page.locator(".role-report");
  await expect(report).toContainText("Lands: 37 High: suggested 31 to 34");
  await expect(report).toContainText("Single removal: 60 High: aim for");
  await expect(report).toContainText("Board wipes: 0 Low: aim for about 6");
  await report.getByText("Ramp: 1").click();
  await expect(report.getByText("Ring", { exact: true })).toBeVisible();
  await expect(report).toContainText(
    "Not known yet for: Goblin Boss, Relic 00",
  );
  await open(page, "Bolt");
  await button(page, "Remove one Bolt").click();
  await look(page, "Stats");
  await expect(report).toContainText("Single removal: 59 aim for");
  await expect(report).not.toContainText("suggested");
});

test("a theme changes the goals, and undo brings the old one back", async ({
  page,
}) => {
  await create(page, LIST.replace("98 Mountain", "38 Mountain\n60 Bolt"));
  const report = page.locator(".role-report");
  const theme = page.getByLabel("Deck theme");
  await look(page, "Stats");
  await expect(report).toContainText("Board wipes: 0 Low: aim for about 6");
  await look(page, "Deck");
  await theme.selectOption("Spellslinger");
  await look(page, "Stats");
  await expect(report).toContainText(
    "Instants and sorceries: 60 High: aim for about 34",
  );
  await expect(report).toContainText("Board wipes: 0 Low: aim for about 4");
  await expect(report).toContainText("leans heavily on your commander");
  await page.reload();
  await expect(theme).toHaveValue("spellslinger");
  await look(page, "Deck");
  await theme.selectOption("Typal (one creature type)");
  await look(page, "Stats");
  await expect(report).toContainText("Creatures of your main type (Goblin): 1");
  await button(page, "Undo").click();
  await expect(theme).toHaveValue("spellslinger");
  await look(page, "Deck");
  await theme.selectOption("No theme");
  await look(page, "Stats");
  await expect(report).toContainText("Board wipes: 0 Low: aim for about 6");
});

test("the problem list names weak spots once the deck is full", async ({
  page,
}) => {
  await create(page, LIST.replace("98 Mountain", "20 Mountain\n78 Bolt"));
  await look(page, "Improve");
  const problems = page.getByRole("region", { name: "Worth a look" });
  await expect(problems).toContainText("Too few lands for these costs: 20");
  await expect(problems).toContainText("Little card draw: 0");
  await expect(problems).toContainText("Few ways to win: 0 cards");
  await expect(problems).not.toContainText("Few answers");
  await open(page, "Bolt");
  await button(page, "Remove one Bolt").click();
  await expect(problems).toBeHidden();
});

test("building limits are saved, and say when nothing can fit", async ({
  page,
}) => {
  await create(page, LIST);
  await look(page, "More");
  const limits = page.locator(".limits");
  await limits.getByText("Build this deck").click();
  await expect(limits).toContainText("fit together");
  await open(page, "Ring");
  await button(page, "Lock Ring").click();
  await expect(button(page, "Unlock Ring")).toBeVisible();
  await look(page, "More");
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
  await look(page, "More");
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
  await open(page, "Ring");
  await button(page, "Lock Ring").click();
  await expect(button(page, "Unlock Ring")).toBeVisible();
  await look(page, "More");
  await page.getByText("Build this deck").click();
  await button(page, "Fill the empty slots").click();
  await expect(page.getByText("Built the deck: added 98 cards")).toBeAttached();
  // It is full now, so building again only says so.
  await button(page, "Fill the empty slots").click();
  await expect(page.getByRole("alert").first()).toContainText("already full");
  await button(page, "Dismiss").click();
  await look(page, "Improve");
  await expect(
    page.getByRole("region", { name: "Worth a look" }),
  ).toBeVisible();
  await open(page, "Ring");
  await expect(button(page, "Unlock Ring")).toBeVisible();
  await button(page, "Close").click();
  await open(page, "Bolt");
  const why = page.getByRole("region", { name: "Why Arcanum added it" });
  await expect(why).toContainText("Single removal: the deck had 0");
  await button(page, "Undo").click();
  await expect(deck(page)).not.toContainText("Bolt");
});

test("build step by step: pick, turn down, skip, undo and finish", async ({
  page,
}) => {
  await create(page, "Commander\n1 Goblin Boss");
  await look(page, "Guide");
  const guide = page.getByRole("region", { name: "Build step by step" });
  const step = guide.getByRole("heading", { level: 2 });
  const pick = guide.getByRole("button", { name: /^Pick / });
  const nameOfFirst = async () =>
    (await pick.first().getAttribute("aria-label"))?.slice("Pick ".length) ??
    "";
  await expect(step).toContainText(": 0 of about");
  const before = await step.innerText();

  const picked = await nameOfFirst();
  await pick.first().click();
  await expect(status(page)).toContainText("2 / 100");
  await expect(step).not.toHaveText(before);
  await expect(step).toBeFocused();
  await button(page, "Undo").click();
  await expect(step).toHaveText(before);
  await expect(button(page, `Pick ${picked}`)).toBeVisible();

  await button(page, `Not this: ${picked}`).click();
  await expect(button(page, `Pick ${picked}`)).toHaveCount(0);

  const skipped = (await step.innerText()).split(":")[0] ?? "";
  await button(page, "Skip this step").click();
  await expect(step).not.toContainText(skipped);
  await expect(guide.getByText("skipped")).toHaveCount(1);

  await button(page, "Finish the deck for me").click();
  await expect(status(page)).toContainText("Legal deck");
  await expect(guide).toHaveCount(0);
  await expect(
    deck(page).getByRole("button", { name: picked, exact: true }),
  ).toHaveCount(0);
  await look(page, "More");
  await expect(button(page, `Allow ${picked} again`)).toBeVisible();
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
  await expect(name("Ring")).toBeVisible();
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
  await open(page, "Relic 01");
  await button(page, "Lock Relic 01").click();
  await expect(button(page, "Unlock Relic 01")).toBeVisible();
  await look(page, "Improve");
  const weak = page.getByRole("region", { name: "Replace first" });
  await expect(weak.getByRole("listitem")).toHaveCount(1);
  await expect(weak).toContainText("Fills none of the deck's goals");
  await expect(weak).toContainText("No theme chosen.");
  const swap = weak.getByRole("button", { name: /^Swap Relic 00 for / });
  const next = (await swap.getAttribute("aria-label"))?.split(" for ")[1] ?? "";
  await swap.press("Enter");
  await expect(page.locator(".deck .open", { hasText: next })).toBeAttached();
  // The button is gone, so the keyboard continues from the heading.
  await expect(
    weak.getByRole("heading", { name: "Replace first" }),
  ).toBeFocused();
  // It looks again by itself. The locked card is never listed.
  await expect(weak).toContainText("No card stands out");
});

test("accept several changes at once, and take them back", async ({ page }) => {
  await create(
    page,
    "Commander\n1 Goblin Boss\n\nDeck\n1 Relic 00\n1 Relic 01\n1 Relic 02\n96 Mountain",
  );
  await look(page, "Improve");
  const region = page.getByRole("region", { name: "Bigger improvements" });
  const one = region.locator(".package").first();
  await one.locator("summary").click();
  await expect(one.getByRole("table")).toContainText("What changes");
  const accept = one.getByRole("button", { name: /^Make these \d changes/ });
  await accept.click();
  await expect(status(page)).toContainText("Saved");
  await look(page, "More");
  await page.locator("summary", { hasText: "History" }).click();
  await expect(
    page.getByText(/Swapped \d cards: Mountain for /).first(),
  ).toBeVisible();
  const ring = page.locator(".deck .open", { hasText: "Ring" });
  await expect(ring).toBeAttached();
  await button(page, "Undo").click();
  await expect(ring).toHaveCount(0);
});

test("pointing at a card shows its picture and text", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "Touch screens cannot point");
  await create(page, LIST);
  await deck(page)
    .getByRole("button", { name: "Ring", exact: true })
    .hover({ position: { x: 30, y: 10 } });
  await expect(page.locator(".peek")).toContainText("Add two mana.");
  await page.mouse.move(2, 2);
  await expect(page.locator(".peek")).toHaveCount(0);
});

test("the deck can be shown as a list or cards, by type or cost", async ({
  page,
}) => {
  await create(page, LIST);
  for (const view of ["List", "Cards"]) {
    await button(page, view).click();
    await button(page, "Cost").click();
    await expect(deck(page)).toContainText("1 mana");
    await button(page, "Type").click();
    await expect(
      deck(page).getByRole("heading", { name: "Artifacts 1" }),
    ).toBeVisible();
  }
});

test("start a deck by picking its commander", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "New deck", exact: true }).click();
  await expect(search(page).getByRole("listitem")).toHaveCount(5);
  await search(page).getByRole("button", { name: "Red" }).click();
  await search(page)
    .getByRole("button", { name: "Goblin Boss", exact: true })
    .click();
  await details(page)
    .getByRole("button", { name: "Start deck with Goblin Boss" })
    .click();
  await expect(status(page)).toContainText("1 / 100");
  await expect(
    page.getByRole("region", { name: "Build step by step" }),
  ).toBeAttached();
  await page.getByRole("link", { name: "Decks" }).click();
  await expect(
    page.getByRole("link", { name: /Goblin Boss.*1 of 100 cards/ }).first(),
  ).toBeVisible();
});

test("find a commander for a card, and keep that card in the deck", async ({
  page,
}) => {
  await page.goto("/new");
  await button(page, "Help me choose").click();
  const finder = page.getByRole("region", { name: "Find a commander" });
  const cards = finder.getByRole("searchbox");
  await expect(finder).toContainText("Add a card or choose something above");
  await cards.fill("count");
  await button(page, "Add Counter").click();
  await expect(cards).toBeFocused();
  await expect(cards).toHaveValue("");
  await expect(button(page, "Remove Counter")).toBeVisible();
  const queen = finder.getByRole("listitem").filter({ hasText: "Pixie Queen" });
  await expect(queen).toContainText(
    "Rewards instants and sorceries, which suits Counter.",
  );

  // Her colors are out.
  await button(page, "Red").click();
  await expect(queen).toHaveCount(0);
  await button(page, "Red").click();
  await finder.getByLabel("Theme").selectOption("Tokens");
  await button(page, "Pixie Queen").click();
  await details(page)
    .getByRole("button", { name: "Start deck with Pixie Queen" })
    .click();
  await expect(status(page)).toContainText("2 / 100");
  await expect(
    page.getByRole("combobox", { name: /theme/i }).first(),
  ).toHaveValue("tokens");
  await open(page, "Counter");
  await expect(button(page, "Unlock Counter")).toBeVisible();
});

test("a deck can start with two commanders that belong together", async ({
  page,
}) => {
  await page.goto("/new?from=help");
  const finder = page.getByRole("region", { name: "Find a commander" });
  await finder.getByLabel("Theme").selectOption("Landfall");
  const pair = finder
    .getByRole("listitem")
    .filter({ hasText: "Two commanders, one deck" });
  await expect(pair).toHaveCount(1);
  await expect(pair.getByText("Fits the theme Landfall.")).toHaveCount(2);
  await pair
    .getByRole("button", { name: /^Start deck with \w+ Twin and \w+ Twin$/ })
    .click();
  await expect(status(page)).toContainText("2 / 100");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /Twin and \w+ Twin/,
  );
});

test("the keyboard never gets lost around the card details", async ({ page }, {
  project,
}) => {
  await create(page, LIST);
  const ring = deck(page).getByRole("button", { name: "Ring", exact: true });
  await ring.focus();
  await page.keyboard.press("Enter");
  await expect(details(page)).toBeFocused();
  // On a phone the details cover the deck, so the deck must be out of reach.
  if (project.name === "phone")
    await expect(deck(page)).toHaveAttribute("inert");
  else await expect(deck(page)).not.toHaveAttribute("inert");
  await page.keyboard.press("Escape");
  await expect(ring).toBeFocused();

  // The button that opened the card goes away with it.
  await page.keyboard.press("Enter");
  await button(page, "Remove one Ring").press("Enter");
  await expect(ring).toHaveCount(0);
  await details(page).press("Escape");
  await expect(
    page.getByRole("navigation", { name: "Deck tools" }).locator(":focus"),
  ).toHaveCount(1);
});

test("see the combos in a deck, and add the card that completes another", async ({
  page,
}) => {
  await create(
    page,
    "Commander\n1 Goblin Boss\n\nDeck\n1 Relic 00\n1 Relic 01\n30 Mountain",
  );
  await look(page, "Guide");
  const region = page.getByRole("region", { name: "Combos" });
  await expect(region.getByRole("status")).toContainText("1 known combo");
  await region.getByText("Goblin Boss + Relic 00 + Relic 01").click();
  await expect(region).toContainText("Tap the boss.");
  await region.locator("summary", { hasText: "Infinite rings" }).click();
  await region.getByRole("button", { name: "Add Ring", exact: true }).click();
  await expect(region.getByRole("status")).toContainText("2 known combos");
});

test("mana symbols stay small and round in a wide row", async ({ page }) => {
  await create(page, LIST.replace("98 Mountain", "38 Mountain\n60 Bolt"));
  await button(page, "List").click();
  const symbol = deck(page).locator('.mana [data-mana="R"]').first();
  await expect(symbol).toBeVisible();
  const box = await symbol.boundingBox();
  expect(box?.width).toBeCloseTo(box?.height ?? 0, 0);
  expect(box?.width).toBeLessThan(30);
});

test("advice that fails to load can be asked for again", async ({ page }) => {
  // First, as a full deck opens with its advice on wide screens.
  await page.route("**/combos", (route) => route.abort());
  await create(
    page,
    "Commander\n1 Goblin Boss\n\nDeck\n1 Relic 00\n98 Mountain",
  );
  await look(page, "Improve");
  const region = page.getByRole("region", { name: "Combos" });
  await expect(region).toContainText("Could not check the cards.");
  await page.unroute("**/combos");
  await region.getByRole("button", { name: "Try again" }).click();
  await expect(region).toContainText("No known combos in this deck.");
});
