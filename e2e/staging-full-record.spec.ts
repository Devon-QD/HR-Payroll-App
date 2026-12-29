import { expect, test, type Page } from "playwright/test";

/**
 * The full record on STAGING: an asset's cost card, the missing details page
 * (one supplier filled in on an asset this test finds blank), what a category
 * must have, and how complete a report is.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000 });
test.setTimeout(180_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/full-record-${name}.png`, fullPage: true });
};

test("fill in a missing detail, then see the record and the reports", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets/setup/missing?detail=supplier");
  await expect(page.getByRole("heading", { level: 1, name: "Missing details" })).toBeVisible({ timeout: 30_000 });
  const row = page.getByTestId("missing-row").first();
  await expect(row).toBeVisible();
  await shot(page, "missing");
  const link = row.getByRole("link").first();
  const asset = (await link.getAttribute("href"))!;
  const label = (await link.textContent())!.trim();
  await row.getByRole("textbox", { name: /^Supplier of/ }).or(row.getByRole("combobox", { name: /^Supplier of/ })).fill("Staging Supplies Ltd");
  await page.getByRole("button", { name: "Save what I filled in" }).click();
  await expect(page.getByText("1 asset updated.").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("missing-row").filter({ hasText: label })).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/assets/setup/missing");
  await expect(page.getByTestId("missing-row").first()).toBeVisible({ timeout: 30_000 });
  await shot(page, "missing-phone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.goto(asset);
  // What was paid, and to whom, is on the Purchase tab.
  await page.getByTestId("asset-detail-tabs").getByRole("button", { name: /^Purchase/ }).click();
  await expect(page.getByText("Staging Supplies Ltd").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("asset-ownership-cost")).toContainText("Price");
  await shot(page, "asset");

  for (const report of ["spending", "warranty?window=all"]) {
    await page.goto(`/reports/assets/${report}`);
    await expect(page.getByTestId("report-completeness")).toContainText("is recorded for", { timeout: 30_000 });
  }
  await shot(page, "report");
});

test("a category says what its assets must have", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets/setup?view=categories");
  await page.getByTestId("asset-setup-panel").or(page.getByRole("link", { name: /Printers/ }).first()).first().waitFor({ timeout: 30_000 });
  await page.getByRole("link", { name: /Printers/ }).first().click();
  await page.getByText("Details these assets must have").click();
  const form = page.getByTestId("must-have-form");
  await expect(form).toContainText("supplier, cost, serial number, warranty end");
  await form.getByLabel(/The usual ones/).uncheck();
  await form.getByLabel("Asset tag").check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await shot(page, "must-have");
  // Back to the usual ones.
  await form.getByLabel(/The usual ones/).check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("It follows the usual ones.").first()).toBeVisible({ timeout: 15_000 });
});
