import { expect, test, type Page } from "playwright/test";

/** All items on STAGING: equipment and supplies in one list, one search, one side panel. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/all-items-${name}.png` });
};
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
const count = async (page: Page, tab: string) => {
  const label = await page.getByTestId("asset-count-filters").filter({ visible: true }).getByRole("link", { name: new RegExp(`^${tab} \\d+$`) }).getAttribute("aria-label");
  return Number(label!.match(/\d+$/)![0]);
};

test("one list holds both kinds, finds either, and opens either beside it", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/assets");
  await expect(page.getByRole("heading", { level: 1, name: "All items" })).toBeVisible({ timeout: 30_000 });
  expect(await count(page, "Everything")).toBe((await count(page, "Equipment")) + (await count(page, "Supplies")));
  await shot(page, "everything");

  // Supplies cannot be ticked: the bulk actions are for equipment.
  await page.goto("/assets?part=supplies");
  const table = page.getByRole("table", { name: "Items" });
  const supply = table.locator('a[href*="item="][aria-label]').first();
  await expect(supply).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /^Select/ }).filter({ visible: true })).toHaveCount(0);
  const [, name, sku] = (await supply.getAttribute("aria-label"))!.match(/^Open (.+) \(([^()]+)\)$/)!;
  await shot(page, "supplies");

  // Its code opens it; closing goes back to the whole list rather than opening it again.
  await page.goto(`/assets?query=${encodeURIComponent(sku!)}`);
  const panel = page.getByTestId("inventory-inspection").filter({ visible: true });
  await expect(panel).toBeVisible();
  await expect(page.getByText(name!, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await shot(page, "supply-open");
  await page.getByRole("link", { name: "Close", exact: true }).filter({ visible: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page).not.toHaveURL(/query=/);

  // A filter only equipment can answer leaves supplies out; the tab says so.
  await page.getByTestId("asset-count-filters").filter({ visible: true }).getByRole("link", { name: /^Ready \d+$/ }).click();
  await expect(page).toHaveURL(/status=AVAILABLE/);
  await expect(table.locator('a[href*="item="][aria-label]')).toHaveCount(0);

  // Links to the old Stock register land on the same supplies.
  await page.goto("/assets/inventory?status=attention");
  await expect(page).toHaveURL(/\/assets\?part=supplies&stock=attention$/);

  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, phone] of [["/assets", "everything"], ["/assets?part=supplies", "supplies"], [`/assets?query=${encodeURIComponent(sku!)}`, "supply-open"]] as const) {
    await page.goto(path);
    await expect(page.getByTestId("asset-count-filters").filter({ visible: true })).toBeVisible();
    await fits(page);
    await shot(page, `${phone}-phone`);
  }
});
