import { expect, test, type Page } from "playwright/test";

/**
 * Opt-in year-end trial on STAGING (never production):
 *   E2E_SPECS=e2e/staging-payroll-trial.spec.ts deploy/staging/run-e2e.sh
 *
 * Enters next year's PAYE and Health Surcharge versions from the readiness
 * checklist (same figures as this year: Budget 2027 changed neither), starts
 * next year's draft tax profiles, then creates the December and January
 * draft employee runs so their figures can be compared. Staging is
 * refreshed from an anonymised copy before every run.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const NEXT = new Date().getUTCFullYear() + 1;
const SOURCE = `Budget ${NEXT} (Guide to the Budget ${NEXT}): no change to the personal allowance, rates or Health Surcharge`;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** Rate saves ask first when open pay runs would be recalculated. */
async function saveRates(page: Page, buttonName: string) {
  await page.getByRole("button", { name: buttonName }).first().click();
  const confirm = page.getByRole("button", { name: /^Save and (recalculate|clear approvals)$/ });
  const asked = await confirm
    .waitFor({ state: "visible", timeout: 5_000 })
    .then(() => true, () => false);
  if (asked) await confirm.click();
}

test("next year's PAYE, Health Surcharge and draft profiles from the checklist", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll");
  const card = page.getByTestId("tax-year-checklist").filter({ visible: true }).first();
  await expect(card).toBeVisible();

  await card.getByRole("link", { name: `Add ${NEXT} rates` }).click();
  await page.waitForURL(/\/payroll\/settings\/paye\/new/);
  await page.locator("#effectiveFrom").fill(`${NEXT}-01-01`);
  await page.locator("#versionLabel").fill(String(NEXT));
  await page.locator("#taxYear").fill(String(NEXT));
  await page.locator("#sourceReference").fill(SOURCE);
  await saveRates(page, "Save PAYE config");
  await page.waitForURL((url) => !url.pathname.endsWith("/new"), { timeout: 30_000 });

  await page.goto("/payroll");
  await card.getByRole("link", { name: `Confirm ${NEXT}` }).click();
  await page.waitForURL(/\/payroll\/settings\/health\/new/);
  await page.locator("#effectiveFrom").fill(`${NEXT}-01-01`);
  await page.locator("#versionLabel").fill(String(NEXT));
  await saveRates(page, "Save config");
  await page.waitForURL((url) => !url.pathname.endsWith("/new"), { timeout: 30_000 });

  await page.goto("/payroll");
  const start = card.getByTestId("start-tax-year-profiles");
  if ((await start.count()) > 0) {
    await start.click();
    await page.getByRole("button", { name: "Start profiles" }).click();
    await expect(card.getByTestId("start-tax-year-profiles")).toHaveCount(0, { timeout: 15_000 });
  }
  await page.reload();
  await expect(card).toContainText(/PAYE rates for \d{4}/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/payroll-trial-checklist.png`, fullPage: true });
});

for (const periodKey of [`${NEXT - 1}-12`, `${NEXT}-01`]) {
  test(`draft employee run for ${periodKey}`, async ({ page }) => {
    await signIn(page);
    await page.goto("/payroll/runs/new");
    await page.locator("#periodKey").fill(periodKey);
    await page.locator('input[name="payeeGroup"][value="EMPLOYEE"]').check({ force: true });
    await page.getByRole("button", { name: "Create draft run" }).first().click();
    await page.waitForURL((url) => /^\/payroll\/runs\/(?!new$)[^/]+/.test(url.pathname), { timeout: 60_000 });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/payroll-trial-${periodKey}.png`, fullPage: true });
  });
}
