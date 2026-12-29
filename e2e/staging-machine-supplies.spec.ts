import { expect, test, type Page } from "playwright/test";

/**
 * Who uses the most on STAGING: the consumption report lists the most costly or
 * the most often first, a row opens to who used it and back, and a machine's
 * own page lists the supplies it uses. Reads only.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000 });
test.setTimeout(120_000);

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/uses-machine-${name}.png`, fullPage: true });
};

test("the report ranks, opens a row, and the machine's page lists what it uses", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/reports/assets/consumption?period=all&by=asset");
  const main = page.locator("main");
  const first = main.getByRole("group", { name: "Show first" });
  await expect(first).toBeVisible({ timeout: 30_000 });
  const order = first.getByRole("button").or(first.getByRole("link"));
  await expect(order).toHaveCount(2);
  await order.nth(1).click();
  await expect(page).toHaveURL(/sort=/);
  await expect(order.nth(1)).toHaveAttribute("aria-pressed", "true");
  await shot(page, "report");

  // A machine opens to what it used, and the way back is there.
  const machine = main.locator('a[href*="only=asset%3A"]').first();
  const name = (await machine.innerText()).trim();
  await machine.click();
  const only = page.getByTestId("consumption-only");
  await expect(only).toContainText(`Only ${name}`, { timeout: 20_000 });
  await expect(main.locator('a[href*="only=item%3A"]').first()).toBeVisible();
  await shot(page, "one-machine");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "one-machine-phone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 1440, height: 1000 });

  await only.getByRole("link", { name: "Open its page" }).click();
  await expect(page).toHaveURL(/\/assets\/c[^/]+$/, { timeout: 20_000 });
  await expect(page.getByTestId("uses-card").filter({ visible: true }).first()).toContainText("Supplies it uses", { timeout: 20_000 });
  await shot(page, "machine-page");
});
