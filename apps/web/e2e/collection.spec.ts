import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const CSV = [
  "Binder Name,Binder Type,Name,Quantity,Proxy",
  "Box,binder,Goblin Boss,1,false",
  "Box,binder,Ring,2,false",
  "Box,binder,=Rign,1,false",
  "Wishes,list,Bolt,4,false",
].join("\n");

test("import a collection and use it while building", async ({ page }) => {
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  const choose = (text: string) =>
    page.getByLabel("CSV or text file").setInputFiles({
      name: "cards.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(text),
    });

  await page.goto("/");
  await page.getByRole("link", { name: "Collection" }).click();
  await expect(page.getByText("Your collection is empty")).toBeVisible();

  // The preview reports what will be left out, and saves nothing.
  await choose(CSV);
  await expect(
    page.getByText("3 cards ready to import, 2 of them different."),
  ).toBeVisible();
  await expect(
    page.getByText('Line 4: There is no card named "=Rign"'),
  ).toBeVisible();
  await expect(
    page.getByText("1 left out, because they may be wishes"),
  ).toBeVisible();
  const downloading = page.waitForEvent("download");
  await button("Download these rows").click();
  const saved = await readFile(await (await downloading).path(), "utf8");
  expect(saved).toContain("Box,binder,'=Rign,1,false,");
  await page.reload();
  await expect(page.getByText("Your collection is empty")).toBeVisible();

  // Unknown columns are chosen by hand. The first row is a card here, not column names.
  await choose("Ring;2\nBolt;1");
  await expect(
    page.getByText("We do not know the columns in this file"),
  ).toBeVisible();
  await expect(button("Import 0 cards")).toBeDisabled();
  await page.getByLabel("The first row has column names").uncheck();
  await page.getByLabel("Card name").selectOption("Column 1 (Ring)");
  await page.getByLabel("Quantity").selectOption("Column 2 (2)");
  await button("Use these columns").click();
  await expect(
    page.getByText("3 cards ready to import, 2 of them different."),
  ).toBeVisible();
  await page.getByLabel("Quantity").selectOption("Not in this file");
  await expect(button("Import 3 cards")).toBeDisabled();
  await button("Use these columns").click();
  await expect(button("Import 2 cards")).toBeEnabled();
  await button("Cancel").click();

  await choose(CSV);
  await button("Import 3 cards").click();
  await expect(page.getByText("3 cards owned, 2 different.")).toBeVisible();
  await expect(page.getByText("Imported 3 cards.")).toBeVisible();

  // The cards come first now, and importing is one press away.
  await expect(page.getByLabel("CSV or text file")).toBeHidden();
  const manage = page.locator("summary", { hasText: "Import or delete" });
  await manage.click();

  // Adding the same file again would double every count.
  await choose(CSV);
  await page.getByLabel("Keep them and add these").check();
  await expect(
    page.getByText("You already imported this exact file"),
  ).toBeVisible();
  await button("Cancel").click();

  // Every owned card can be looked through.
  const mine = page.getByRole("region", { name: "Find cards" });
  await expect(mine.getByRole("listitem")).toHaveCount(2);
  await mine.getByRole("button", { name: "Red" }).click();
  await mine.getByRole("button", { name: "Ring", exact: true }).click();
  await expect(
    page.getByRole("complementary", { name: "Card details" }),
  ).toContainText("You own 2");

  await page.getByRole("link", { name: "New deck" }).click();
  await button("Bring a decklist").click();
  await page.getByLabel("Deck name").fill("Owned cards");
  await page
    .getByLabel("Paste a decklist")
    .fill("Commander\n1 Goblin Boss\n\nDeck\n1 Ring\n1 Bolt\n30 Mountain");
  await button("Create deck").click();
  await expect(
    page.getByText("You are missing 1 card, not counting basic lands."),
  ).toBeVisible();
  await page.getByText("Buy missing cards", { exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Buy on TCGplayer (new tab)" }),
  ).toHaveAttribute("href", /c=1%20Bolt$/);
  await button("Add cards").click();
  await page.getByLabel("Only cards I own").check();
  await expect(
    page.getByRole("region", { name: "Find cards" }).getByRole("listitem"),
  ).toHaveCount(2);
  await expect(page.getByText("You own 2")).toBeVisible();

  await page.goto("/collection");
  await manage.click();
  await button("Delete collection").click();
  await button("Delete for good").click();
  await expect(page.getByText("Your collection is empty")).toBeVisible();
});
