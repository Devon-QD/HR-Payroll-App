import { expect, test } from "playwright/test";

/**
 * The Assets page on STAGING: five summary tiles, and clicking an asset
 * opens it in the side panel (keeping the list), which closes again.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

test("tiles, then an asset opens beside the list and closes", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/assets");
  for (const label of ["Total assets", "Assigned", "Available", "In repair", "Overdue loans"]) {
    await expect(page.getByText(label, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  }

  const firstRow = page.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true }).first();
  await expect(firstRow).toBeVisible();
  await firstRow.click();
  await expect(page).toHaveURL(/\/assets\?(.*&)?asset=/);
  const panel = page.getByTestId("asset-preview").filter({ visible: true }).first();
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Open record")).toBeVisible();
  await expect(panel).toContainText("Last verified");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/assets-page-preview.png` });

  await panel.getByRole("link", { name: "Close preview" }).click();
  await expect(page).not.toHaveURL(/asset=/);
  await expect(page.getByTestId("asset-preview")).toHaveCount(0);
});
