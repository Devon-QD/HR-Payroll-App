import { expect, test } from "playwright/test";

/**
 * Organisation themes on STAGING (read-only): the ten themes are offered
 * and the organisation's saved theme (copied from production, whichever it
 * is now) is the one selected and applied.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD,
  "staging only",
);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

test("ten organisation themes; the saved one stays applied", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/administration/appearance");
  const radios = page.locator('input[type="radio"][name="palette"]');
  for (const label of [
    "Dusty Iris",
    "Denim Blue",
    "Naval Navy",
    "Peacock Teal",
    "Harbour Teal",
    "Sage Green",
    "Mulberry",
    "Rosewood",
    "Warm Terracotta",
    "Iron Ore",
  ]) {
    await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
  }
  for (const retired of ["EdgeConnect Violet", "Trust Blue", "Modern Emerald", "Soft Indigo", "Executive Slate"]) {
    await expect(page.getByText(retired, { exact: true })).toHaveCount(0);
  }
  expect(await radios.count()).toBeGreaterThanOrEqual(10);
  const saved = page.locator('input[type="radio"][name="palette"]:checked');
  await expect(saved).toHaveCount(1);
  await expect(page.locator("html")).toHaveAttribute("data-theme", (await saved.getAttribute("value"))!);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/org-themes.png`, fullPage: true });
});
