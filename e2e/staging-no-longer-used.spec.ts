import { expect, test, type Page } from "playwright/test";

/**
 * No longer used on STAGING: an asset is retired with a reason and what
 * happened to it, its page says so, the report counts it, and it goes back in
 * use. Leaves the asset available, as it was.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000 });
test.setTimeout(240_000);

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/no-longer-used-${name}.png`, fullPage: true });
};

test("an asset is retired with a reason, counted in the report, and put back in use", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/assets?status=AVAILABLE");
  const row = page.locator('a[href*="asset="]').filter({ visible: true }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  const id = new URL(`https://x${await row.getAttribute("href")}`).searchParams.get("asset")!;
  const act = async (name: string) => {
    await page.goto(`/assets/${id}`);
    await expect(async () => {
      await page.getByRole("button", { name: "Asset actions" }).filter({ visible: true }).first().click({ timeout: 2_000 });
      await page.getByRole("menuitem", { name }).click({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
  };

  await page.goto("/reports/assets/lifetimes");
  await expect(page.getByRole("heading", { name: "How long things last" })).toBeVisible({ timeout: 20_000 });
  await shot(page, "report-before");

  await act("No longer used");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Why is it no longer used?").selectOption({ label: "Lost" });
  await expect(dialog.getByLabel("What happened to it?")).toHaveCount(0);
  await dialog.getByLabel("Why is it no longer used?").selectOption({ label: "Too old" });
  await dialog.getByLabel("What happened to it?").selectOption({ label: "Sold" });
  await dialog.getByLabel(/^Money received/).fill("250");
  await dialog.getByRole("checkbox").check();
  await shot(page, "form");
  await dialog.getByRole("button", { name: "Save" }).click();
  const retired = page.getByTestId("asset-retirement");
  await expect(retired).toContainText("No longer used since", { timeout: 30_000 });
  await expect(retired).toContainText("Too old · Sold");
  await expect(retired).toContainText("250");
  await shot(page, "asset");

  await page.goto("/reports/assets/lifetimes");
  await expect(page.getByTestId("lifetimes-reasons")).toContainText("Too old", { timeout: 20_000 });
  await expect(page.getByText("Received from sales").first()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await shot(page, "report-phone");
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.goto(`/assets/${id}`);
  await expect(async () => {
    await page.getByTestId("asset-reinstate").click({ timeout: 2_000 });
    await expect(dialog.getByLabel("Why is it back?")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await dialog.getByLabel("Why is it back?").fill("Browser test put it back");
  await dialog.getByRole("button", { name: "Reinstate asset" }).click();
  await expect(retired).toHaveCount(0, { timeout: 30_000 });
});
