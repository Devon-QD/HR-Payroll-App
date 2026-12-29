import { expect, test, type Page } from "playwright/test";

/**
 * How much to order on STAGING: an item on the reorder list shows how its
 * amount was worked out, on Resources and on the item's own page. Reads only.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000 });
test.setTimeout(120_000);

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/order-${name}.png`, fullPage: true });
};

test("an order amount shows the sum behind it", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/assets/overview");
  const card = page.getByTestId("overview-reorder");
  await expect(card).toBeVisible({ timeout: 30_000 });
  const row = card.getByRole("listitem").filter({ has: page.locator('a[href*="/assets/inventory?item="]') }).filter({ has: page.getByTestId("order-why") }).first();
  await row.getByText("How this was worked out").click();
  const sum = row.getByTestId("order-why").getByRole("listitem");
  await expect(sum.first()).toBeVisible();
  const said = await sum.first().innerText();
  await shot(page, "overview");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "overview-phone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1440, height: 1000 });

  // The item's own page gives the same sum, open.
  const id = new URL(`https://x${await row.locator('a[href*="/assets/inventory?item="]').first().getAttribute("href")}`).searchParams.get("item")!;
  await page.goto(`/assets/inventory/items/${id}`);
  await expect(page.getByTestId("order-why").first()).toContainText(said, { timeout: 20_000 });
  await shot(page, "item");
});
