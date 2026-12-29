import { expect, test, type Page } from "playwright/test";

/**
 * Who uses the most on STAGING: a supply given to somebody shows in the stock
 * use report by item, opens to who used it, and is listed on their page.
 * Adds one item, archived at the end.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000 });
test.setTimeout(240_000);

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/uses-${name}.png`, fullPage: true });
};

test("a row in the stock use report opens, and the person's page lists what they use", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  const name = `E2E use mouse ${Date.now().toString(36).toUpperCase()}`;
  await page.goto("/assets/inventory/items/new");
  await page.locator("#item-name").fill(name);
  await page.locator("#item-category").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Add item" }).click();
  await page.waitForURL(/\/assets\/inventory\/items\/(?!new)[^/?]+$/, { timeout: 30_000 });
  const itemUrl = page.url();
  const quick = page.getByTestId("quick-stock");
  const search = quick.locator("#quick-search");
  const ticket = quick.getByTestId("quick-ticket");
  await page.goto("/assets/inventory/quick?mode=receive");
  await expect(quick.getByRole("tab", { name: "Receive in" })).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
  await search.fill(name);
  await search.press("Enter");
  await ticket.getByLabel(`Quantity of ${name}`).fill("5");
  await ticket.getByTestId("quick-post").click();
  await expect(page.getByText(/^Received: /).first()).toBeVisible({ timeout: 30_000 });

  let person = "";
  for (const quantity of ["2", "1"]) {
    await page.goto("/assets/inventory/quick");
    await expect(quick.getByRole("tab", { name: "Issue out" })).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
    await search.fill(name);
    await quick.getByTestId("quick-item").first().click();
    await ticket.getByLabel(`Quantity of ${name}`).fill(quantity);
    await search.fill(person || "a");
    await quick.getByTestId("quick-person").first().click();
    person = (await ticket.getByTestId("quick-chosen-person").innerText()).split(" (")[0]!.trim();
    await ticket.getByTestId("quick-post").click();
    await expect(page.getByText(/^(Issued|Given out): /).first()).toBeVisible({ timeout: 30_000 });
  }

  // By item, most often first; the item opens to who used it.
  await page.goto("/reports/assets/consumption?period=12-months&by=item&sort=often");
  await expect(page.getByRole("button", { name: "Most often" }).or(page.getByRole("link", { name: "Most often" })).first()).toHaveAttribute("aria-pressed", "true");
  await shot(page, "report");
  // The item is named twice: in the pace table it opens its page, in the breakdown who used it.
  await page.locator('a[href*="only=item%3A"]').filter({ hasText: name }).first().click();
  const only = page.getByTestId("consumption-only");
  await expect(only).toContainText(`Only ${name}`, { timeout: 20_000 });
  const mine = page.getByRole("row").filter({ hasText: person }).filter({ has: page.getByRole("link", { name: person }) }).first();
  await expect(mine).toContainText("2");
  await shot(page, "who-used-it");

  // And the person opens to what they used.
  await mine.getByRole("link", { name: person }).click();
  await expect(only).toContainText(`Only ${person}`, { timeout: 20_000 });
  await expect(page.getByRole("link", { name, exact: true }).first()).toBeVisible();
  await only.getByRole("link", { name: "Open its page" }).click();
  await page.waitForURL(/\/assets\/holders\//, { timeout: 20_000 });
  const card = page.getByTestId("uses-card");
  await expect(card).toContainText(name);
  await expect(card.getByRole("listitem").filter({ hasText: name })).toContainText("2 times");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await shot(page, "person-phone");
  await card.getByRole("link", { name: "Full report" }).click();
  await expect(only).toContainText(`Only ${person}`, { timeout: 20_000 });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(itemUrl);
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible({ timeout: 20_000 });
});
