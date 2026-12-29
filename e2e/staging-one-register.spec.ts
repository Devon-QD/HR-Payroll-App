import { expect, test, type Page } from "playwright/test";

/** One view per register on STAGING: a card on the Overview, then its equipment and supplies together. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.setTimeout(120_000);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000 });

const shots = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/one-register-${name}.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/one-register-${name}-phone.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name} fits a phone`).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
};

test("a register shows its equipment and supplies together", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/assets/overview");
  const card = page.getByTestId("overview-registers").getByRole("listitem").filter({ has: page.getByRole("button", { name: "Open ICT", exact: true }) });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText("equipment");
  await expect(card).toContainText(/suppl(y|ies)/);
  await shots(page, "overview");

  await card.getByRole("button", { name: "Open ICT" }).click();
  await page.waitForURL(/\/assets\?register=/);
  const parts = page.getByTestId("asset-count-filters").filter({ visible: true });
  await expect(parts.getByRole("link", { name: /^Everything/ })).toHaveAttribute("aria-current", "page", { timeout: 15_000 });
  // Both kinds are rows of one table, by name.
  const supplies = page.getByRole("table", { name: "Items" }).locator('a[href*="item="][aria-label]');
  const equipment = page.getByRole("table", { name: "Items" }).locator('a[href*="asset="][aria-label]');
  await expect(supplies.first()).toBeVisible();
  await expect(equipment.first()).toBeVisible();
  await shots(page, "both");

  await parts.getByRole("link", { name: /^Supplies/ }).click();
  await expect(parts.getByRole("link", { name: /^Supplies/ })).toHaveAttribute("aria-current", "page", { timeout: 15_000 });
  await expect(equipment).toHaveCount(0);
  await shots(page, "supplies");
  await supplies.first().click();
  await page.waitForURL(/[?&]item=/);
  await expect(page.getByTestId("inventory-inspection").filter({ visible: true }).first()).toBeVisible();

  await page.goBack();
  await parts.getByRole("link", { name: /^Equipment/ }).click();
  await expect(supplies).toHaveCount(0, { timeout: 15_000 });
});
