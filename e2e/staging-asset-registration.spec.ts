import { expect, test, type Page } from "playwright/test";

/**
 * Asset enterprise phase B on STAGING:
 *  - Standard and Advanced Add on one form; switching never loses a value
 *  - a year-only purchase date and an unknown cost from an older register,
 *    through draft → approval → asset page, shown as recorded
 *  - a serial number typed differently is flagged while typing and refused
 *    on submit
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_ASSET_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !APPROVER || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const STAMP = Date.now().toString(36).toUpperCase();
const MODEL = `Regcheck${STAMP}`;
const SERIAL = `REG-${STAMP}`;

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** Opens a new-asset form in Standard, with a category chosen when categories are set up. */
async function openNewAsset(page: Page) {
  await page.goto("/assets/new");
  await page.evaluate(() => {
    try {
      window.localStorage.removeItem("turhc.assets.entryMode");
    } catch {}
  });
  await page.reload();
  const form = page.getByTestId("asset-form").filter({ visible: true });
  await expect(form).toBeVisible();
  const category = form.locator('select[name="categoryDefinitionId"]');
  if ((await category.count()) > 0) {
    const value = await category.evaluate((el) => [...(el as HTMLSelectElement).options].find((o) => o.value && !o.disabled)?.value ?? "");
    await category.selectOption(value);
    // Another spec may have made a detail required on that category; fill any.
    const required = form.locator('[data-testid="asset-category-fields"] input[required]');
    for (let i = 0; i < (await required.count()); i += 1) await required.nth(i).fill("1");
    const requiredSelects = form.locator('[data-testid="asset-category-fields"] select[required]');
    for (let i = 0; i < (await requiredSelects.count()); i += 1) {
      const option = await requiredSelects.nth(i).evaluate((el) => [...(el as HTMLSelectElement).options].find((o) => o.value)?.value ?? "");
      await requiredSelects.nth(i).selectOption(option);
    }
  }
  return form;
}

test("Standard and Advanced Add: switching keeps what was typed", async ({ page }) => {
  await signIn(page, ADMIN);
  const form = await openNewAsset(page);
  const switcher = page.getByTestId("entry-mode-switch").filter({ visible: true });
  const supplier = form.locator('input[name="supplierName"]');

  await expect(form.locator('input[name="modelName"]')).toBeVisible();
  await expect(supplier).toBeHidden();
  await switcher.getByRole("radio", { name: "Advanced" }).click();
  await expect(supplier).toBeVisible();
  await supplier.fill("Kept Supplier Ltd");
  await switcher.getByRole("radio", { name: "Standard" }).click();
  await expect(supplier).toBeHidden();
  await switcher.getByRole("radio", { name: "Advanced" }).click();
  await expect(supplier).toHaveValue("Kept Supplier Ltd");
});

test("an older asset with a year-only purchase date and unknown cost reads as recorded", async ({ page, browser }) => {
  await signIn(page, ADMIN);
  const form = await openNewAsset(page);
  await page.getByTestId("entry-mode-switch").filter({ visible: true }).getByRole("radio", { name: "Advanced" }).click();

  await form.locator('input[name="manufacturer"]').fill("E2E");
  await form.locator('input[name="modelName"]').fill(MODEL);
  await form.locator('input[name="serialNumber"]').fill(SERIAL);
  await form.locator('select[name="purchaseDatePrecision"]').selectOption("YEAR");
  await form.locator('input[name="purchaseDate"]').fill("2019");
  await form.locator('select[name="purchaseCostCertainty"]').selectOption("UNKNOWN");
  await expect(form.locator('input[name="purchaseCost"]')).toHaveCount(0);
  await form.locator('input[name="isHistoricalRecord"]').check();
  await form.locator('input[name="informationSource"]').fill("2019 paper inventory");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asset-new-advanced.png`, fullPage: true });
  await form.getByRole("button", { name: "Submit for review" }).first().click();
  await page.waitForURL(/\/assets\/drafts\?submitted=1/, { timeout: 30_000 });

  const approverContext = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const approver = await approverContext.newPage();
  await signIn(approver, APPROVER);
  await approver.goto("/assets/drafts");
  const row = approver.getByTestId("draft-row").filter({ hasText: MODEL, visible: true }).first();
  await row.getByRole("button", { name: "Approve and create" }).click();
  await approver.waitForURL(/\/assets\/c[a-z0-9]+/, { timeout: 30_000 });
  const main = approver.locator("main");
  await main.getByTestId("asset-more-details").filter({ visible: true }).first().locator("summary").click();
  await expect(main.getByText("From an older register · 2019 paper inventory").first()).toBeVisible();
  // Purchase date and cost are on the Purchase tab.
  await main.getByTestId("asset-detail-tabs").filter({ visible: true }).first().getByRole("button", { name: /^Purchase/ }).click();
  const financials = main.getByTestId("asset-section-financials").filter({ visible: true }).first();
  // A year-only date is never shown as 1 January, and an unknown cost is never 0.
  await expect(financials.getByText("2019", { exact: true }).first()).toBeVisible();
  await expect(main.getByText("1 Jan 2019")).toHaveCount(0);
  await expect(financials.getByText("Unknown", { exact: true }).first()).toBeVisible();
  if (SHOTS) await approver.screenshot({ path: `${SHOTS}/asset-historical-record.png`, fullPage: true });
  await approverContext.close();
});

test("a serial typed differently is flagged while typing and refused on submit", async ({ page }) => {
  await signIn(page, ADMIN);
  const form = await openNewAsset(page);
  await form.locator('input[name="modelName"]').fill(`${MODEL} duplicate`);
  // Same serial with different case, spacing and dashes.
  await form.locator('input[name="serialNumber"]').fill(SERIAL.toLowerCase().replace("-", " "));
  await form.locator('input[name="modelName"]').click();
  await expect(form.getByTestId("serialNumber-duplicate")).toContainText("already has this serial number", { timeout: 15_000 });
  await form.getByRole("button", { name: "Submit for review" }).first().click();
  await expect(page.getByText(/already has this serial number/).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/assets\/new/);
});
