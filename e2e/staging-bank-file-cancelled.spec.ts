import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * STAGING only (anonymised copy, refreshed every run): a payment batch made on
 * a posted pay run, its file, and that nobody can download it once cancelled.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_PAYROLL_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !APPROVER || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
const says = (page: Page, message: string | RegExp) => expect(page.locator("[data-sonner-toast]").filter({ hasText: message }).first()).toBeVisible({ timeout: SETTLE });
async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}
async function step(page: Page, name: string, message: string) {
  await button(page, name).click({ timeout: SETTLE });
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).filter({ visible: true }).getByRole("button", { name, exact: true }).click();
  await says(page, message);
}
/** Whoever makes a batch can't approve it. */
async function secondPersonApproves(browser: Browser, batch: string) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await signIn(page, APPROVER);
  await page.goto(batch);
  await step(page, "Approve batch", "Payment batch approved.");
  await context.close();
}
async function pick(page: Page, menu: string, item: string) {
  await expect(async () => {
    await button(page, menu).click();
    await expect(page.getByRole("menuitem", { name: item, exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: SETTLE });
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

test("a cancelled payment batch no longer offers its file, and every step says it worked", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, ADMIN);

  // The newest posted run whose payments are not all in a batch already.
  await page.goto("/payroll/runs");
  await expect(page.locator('a[href^="/payroll/runs/c"]').first()).toBeAttached({ timeout: SETTLE });
  const runs = await page.locator('a[href^="/payroll/runs/c"]').evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute("href")!.split("/")[3]!.split("?")[0]!))]);
  let batch = "";
  for (const id of runs.slice(0, 8)) {
    await page.goto(`/payroll/runs/${id}/payments`);
    const batches = () => page.locator(`main a[href^="/payroll/runs/${id}/payments/c"]`).evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute("href")!).filter((href) => href.split("/").length === 6))]);
    await expect(page.locator("main")).toBeVisible({ timeout: SETTLE });
    const prepare = button(page, "Prepare payments");
    // The buttons arrive in the page header after the page itself.
    if (!(await prepare.or(button(page, "Payment actions")).first().waitFor({ timeout: 8_000 }).then(() => true, () => false))) continue;
    if (await prepare.isVisible()) {
      await prepare.click();
      await expect(button(page, "Payment actions")).toBeVisible({ timeout: SETTLE });
    }
    if (!(await button(page, "Payment actions").isVisible())) continue;
    const before = await batches();
    await pick(page, "Payment actions", "Create tracking batch");
    const made = await expect.poll(async () => (await batches()).find((href) => !before.includes(href)) ?? "", { timeout: 8_000 }).not.toBe("").then(() => true, () => false);
    if (!made) continue;
    batch = (await batches()).find((href) => !before.includes(href))!;
    break;
  }
  expect(batch, "a posted run with payments still to batch").not.toBe("");

  await page.goto(batch);
  await pick(page, "Batch actions", "Generate file");
  await says(page, "Download is available.");
  await expect(async () => {
    await page.goto(batch);
    await button(page, "Batch actions").click();
    await expect(page.getByRole("menuitem", { name: "Download file", exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: SETTLE });
  await page.keyboard.press("Escape");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bank-file-made.png` });

  await pick(page, "Batch actions", "Cancel batch");
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog")).filter({ hasText: "Cancel this payment batch?" });
  await dialog.locator("textarea, input[type=text], input:not([type])").first().fill("Browser test");
  await dialog.getByRole("button", { name: "Cancel batch" }).click();
  await says(page, "Batch cancelled.");
  await expect(page.locator("main").getByText("Cancelled", { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });

  await page.goto(batch);
  // A click before the page is ready does nothing, so try again.
  await expect(async () => {
    await button(page, "Batch actions").click();
    await expect(page.getByRole("menuitem", { name: "Back to Payments" })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: SETTLE });
  for (const gone of ["Download file", "First Citizens worksheet", "Mark sent", "Generate file"]) await expect(page.getByRole("menuitem", { name: gone, exact: true })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/bank-file-cancelled.png` });
  for (const file of ["download", "fcb-worksheet"]) {
    const response = await page.request.get(`${batch}/${file}`, { maxRedirects: 0 });
    expect([303, 409], file).toContain(response.status());
  }

  // The payments can go in a new batch, and each step on it says it worked.
  const payments = batch.split("/").slice(0, 5).join("/");
  await page.goto(payments);
  await pick(page, "Payment actions", "Create tracking batch");
  await says(page, /Created batch/);
  const again = page.locator(`main a[href^="${payments}/c"]`);
  await expect.poll(() => again.evaluateAll((links, old) => links.map((link) => link.getAttribute("href")!).filter((href) => href.split("/").length === 6 && href !== old).length, batch), { timeout: SETTLE }).toBeGreaterThan(0);
  const second = (await again.evaluateAll((links, old) => links.map((link) => link.getAttribute("href")!).find((href) => href.split("/").length === 6 && href !== old), batch))!;
  await secondPersonApproves(browser, second);
  await page.goto(second);
  await step(page, "Mark sent", "Batch marked sent to bank.");
  await step(page, "Mark reconciled", "Batch reconciled.");
});
