import { expect, test, type Page } from "playwright/test";

/** One Counts page and one Setup page on STAGING, with the old addresses still working. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/counts-setup-${name}.png` });
};
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

test("every count and every setting has one way in", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  const title = page.getByRole("heading", { level: 1 });
  const tabs = page.getByRole("navigation", { name: "Counts" }).filter({ visible: true });
  await page.goto("/assets/count");
  await expect(title).toHaveText("Counts", { timeout: 30_000 });
  await expect(page.getByTestId("count-list")).toBeVisible();
  await shot(page, "due");
  await tabs.getByRole("link", { name: "Stock counts" }).click();
  await expect(page.getByRole("button", { name: "Start the count" })).toBeVisible({ timeout: 20_000 });
  await tabs.getByRole("link", { name: "Equipment checks" }).click();
  await expect(page.getByRole("button", { name: "New check" })).toBeVisible({ timeout: 20_000 });
  await shot(page, "checks");

  for (const [old, now] of [["/assets/inventory/stocktakes?register=none", /\/assets\/count\?view=supplies&register=none$/], ["/assets/verifications", /\/assets\/count\?view=equipment$/]] as const) {
    await page.goto(old);
    await expect(page).toHaveURL(now);
    await expect(title).toHaveText("Counts");
  }

  await page.goto("/assets/settings");
  await expect(title).toHaveText("Setup", { timeout: 20_000 });
  await shot(page, "setup");
  const links = page.getByTestId("resource-setup").getByRole("link");
  const hrefs = await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")!));
  expect(new Set(hrefs).size).toBe(hrefs.length);
  expect(hrefs.length).toBeGreaterThan(10);
  // Each opens, and Setup stays lit in the menu.
  const menu = page.locator('[data-slot="context-nav"]').filter({ visible: true });
  for (const href of hrefs) {
    await page.goto(href);
    await expect(title.first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Page not found")).toHaveCount(0);
    await expect(menu.getByRole("link", { name: "Setup", exact: true }), href).toHaveAttribute("aria-current", "page");
  }

  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, name] of [["/assets/count", "due"], ["/assets/settings", "setup"]] as const) {
    await page.goto(path);
    await expect(title.first()).toBeVisible({ timeout: 20_000 });
    await fits(page);
    await shot(page, `${name}-phone`);
  }
});
