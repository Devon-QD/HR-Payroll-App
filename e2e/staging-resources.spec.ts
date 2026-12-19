import { expect, test, type Page } from "playwright/test";

/**
 * Resources on STAGING: the module's new name and menu groups, and the
 * Overview with figures from both engines and one Needs attention list.
 * Reads only.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(120_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("Resources groups assets and stock in one menu, and its Overview opens the records", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets/overview");
  await expect(page.getByRole("heading", { level: 1, name: "Resources" })).toBeVisible({ timeout: 30_000 });

  // One menu, grouped by engine, every existing page still in it.
  const menu = page.locator('[data-slot="context-nav"]').filter({ visible: true });
  for (const [group, links] of [
    ["Assets", ["Asset register", "Verification"]],
    ["Inventory", ["Stock register", "Receive stock", "Issue stock", "Stocktakes"]],
    ["Operations", ["Find by tag", "Move stock", "Stock history"]],
    ["Management", ["Locations", "Departments", "Reports", "Stock settings", "Asset setup"]],
  ] as const) {
    const g = menu.getByRole("group", { name: group, exact: true });
    for (const name of links) await expect(g.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await expect(menu.getByRole("link", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page");

  // Figures from both engines; each opens its records.
  const assets = page.getByTestId("overview-assets");
  const stock = page.getByTestId("overview-stock");
  await expect(assets.getByRole("link", { name: /Registered assets/ })).toHaveAttribute("href", "/assets");
  await expect(stock.getByRole("link", { name: /Need restocking/ })).toHaveAttribute("href", "/assets/inventory?status=attention");
  await expect(page.getByTestId("overview-attention").getByRole("heading", { name: "Needs attention" })).toBeVisible();

  // A row opens its record (stock item, asset or leaver), or nothing needs attention.
  const rows = page.getByTestId("overview-attention").getByRole("link");
  if (await rows.count()) {
    const href = (await rows.first().getAttribute("href"))!;
    expect(href).toMatch(/^\/(assets\/inventory\?item=|assets\/[^/]+$|people\/employees\/[^/]+\/assets$)/);
  } else {
    await expect(page.getByText("Nothing needs attention")).toBeVisible();
  }

  // Old addresses keep working.
  await page.goto("/assets");
  await expect(page.getByRole("heading", { level: 1, name: "Asset register" })).toBeVisible({ timeout: 30_000 });
  await page.goto("/assets/inventory");
  await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toBeVisible({ timeout: 30_000 });
});

test("stock to reorder reaches Home's Needs you, with one Resources count for assets and stock", async ({ page }) => {
  await signIn(page);
  // Staging carries production's stock: check only when some of it needs ordering.
  await page.goto("/assets/overview");
  await expect(page.getByTestId("overview-attention")).toBeVisible({ timeout: 30_000 });
  const needing = page.getByTestId("overview-attention").locator('a[href^="/assets/inventory?item="]');
  test.skip((await needing.count()) === 0, "no stock at or below its reorder point on this copy");

  await page.goto("/");
  const chip = page.getByRole("link", { name: /^Resources \d+$/ }).first();
  await expect(chip).toBeVisible({ timeout: 30_000 });
  expect(await chip.getAttribute("href")).toMatch(/^\/assets\/(overview|inventory\?status=attention)$/);
  await chip.click();
  await expect(page).toHaveURL(/\/assets\/(overview|inventory\?status=attention)$/);
});
