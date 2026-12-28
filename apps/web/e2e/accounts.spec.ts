import { randomInt } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";

const account = () => String(randomInt(1e9, 1e12));
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function choose(page: Page, id: string) {
  await page.getByRole("textbox", { name: "Account" }).fill(id);
  await button(page, "Allow").click();
}
async function signIn(page: Page, id: string, provider = "Google") {
  await page.goto("/sign-in");
  await button(page, `Continue with ${provider}`).click();
  await choose(page, id);
  await expect(page.getByRole("link", { name: "Account" })).toBeVisible();
}
async function makeDeck(page: Page, name: string) {
  await page.goto("/new?from=list");
  await page.getByLabel("Deck name").fill(name);
  await page.getByLabel("Paste a decklist").fill("1 Ring");
  await button(page, "Create deck").click();
  await page.waitForURL(/\/decks\//);
  return page.url();
}

test("people sign in to reach a page, and see only their own decks", async ({
  page,
  browser,
}) => {
  await page.goto("/new?from=list");
  await expect(page).toHaveURL("/sign-in?next=%2Fnew");
  await button(page, "Continue with Google").click();
  const ann = account();
  await choose(page, ann);
  await expect(page).toHaveURL("/new");
  const address = await makeDeck(page, "Plans of Ann");

  const other = await browser.newContext({ baseURL: new URL(address).origin });
  const visitor = await other.newPage();
  await visitor.goto(address);
  await expect(visitor).toHaveURL(/\/sign-in\?next=%2Fdecks/);
  await button(visitor, "Continue with Discord").click();
  await choose(visitor, account());
  await expect(visitor.getByText("404")).toBeVisible();
  await visitor.goto("/");
  await expect(visitor.getByText("Plans of Ann")).toHaveCount(0);
  await other.close();

  const cookies = await page.context().cookies();
  expect(cookies).toMatchObject([
    { name: "session", httpOnly: true, sameSite: "Lax" },
  ]);

  await page.goto("/account");
  await button(page, "Sign out").click();
  await expect(page).toHaveURL("/sign-in");
  await page.goto(address);
  await expect(page).toHaveURL(/\/sign-in/);
  await signIn(page, ann);
  await expect(page.getByText("Plans of Ann").first()).toBeVisible();
});

test("a change made after signing out elsewhere is not lost silently", async ({
  page,
}) => {
  await signIn(page, account());
  await makeDeck(page, "Open deck");
  await page.context().clearCookies();
  await page.getByRole("button", { name: "Ring", exact: true }).click();
  await button(page, "Lock Ring").click();
  await expect(page.locator(".editor .alerts")).toContainText(
    "You are signed out, so this change was not saved.",
  );
});

test("connect a second account, download the data, then delete it all", async ({
  page,
}) => {
  const discord = account();
  await signIn(page, account());
  await makeDeck(page, "Shared deck");
  await page.goto("/account");
  await button(page, "Connect Discord").click();
  await choose(page, "nobody");
  await expect(page.getByRole("main")).toContainText("You cancelled");
  await button(page, "Connect Discord").click();
  await choose(page, discord);
  await expect(page.getByRole("main")).toContainText(
    "You sign in with Google or Discord.",
  );
  await button(page, "Sign out on all devices").click();
  await expect(page).toHaveURL("/sign-in");
  await signIn(page, discord, "Discord");
  await expect(page.getByText("Shared deck").first()).toBeVisible();

  const data = await page.request.get("/api/account/export");
  expect(await data.json()).toMatchObject({
    decks: [{ backup: { name: "Shared deck" }, history: [{ number: 1 }] }],
  });

  await page.goto("/account");
  await button(page, "Delete account").click();
  await expect(button(page, "Keep my account")).toBeFocused();
  await button(page, "Delete everything").click();
  await expect(page.getByRole("main")).toContainText("were deleted");
  await signIn(page, discord, "Discord");
  await expect(
    page.getByRole("heading", { name: "Build your first deck" }),
  ).toBeVisible();
});

test("the pages fit the narrowest phones", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
  await page.goto("/sign-in");
  expect(await overflow()).toBeLessThanOrEqual(0);
  await signIn(page, account());
  await page.goto("/account");
  expect(await overflow()).toBeLessThanOrEqual(0);
  const bar = page.locator(".site");
  expect(
    await bar.evaluate((element) => element.scrollWidth - element.clientWidth),
  ).toBeLessThanOrEqual(0);
});

test("anyone can read what Arcanum is and its privacy policy", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  const answer = await page.goto("/");
  expect(answer?.headers()["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  await expect(button(page, "Continue with Google")).toBeVisible();
  await page
    .getByRole("main")
    .getByRole("link", { name: "Privacy policy" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Privacy policy" }),
  ).toBeVisible();
  // The browser reports anything that the security policy blocks.
  expect(errors).toEqual([]);
});
