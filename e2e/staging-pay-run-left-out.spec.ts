import { expect, test } from "playwright/test";

/**
 * A pay run when someone still Active has no contract left, on STAGING: they
 * are left out and named, and everyone else can be paid. run-e2e.sh plans one
 * last day in 10 days. The draft run made here is deleted again.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

test("someone whose contract has ended is left out, and the rest of the run goes ahead", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });

  // The first month without a run that starts after the planned last day.
  const lastDay = new Date(Date.now() + 10 * 86_400_000);
  let opened = false;
  for (let ahead = 1; ahead <= 12 && !opened; ahead += 1) {
    const month = new Date(Date.UTC(lastDay.getUTCFullYear(), lastDay.getUTCMonth() + ahead, 1));
    await page.goto("/payroll/runs/new");
    await page.locator("#periodKey").fill(month.toISOString().slice(0, 7));
    await page.locator('input[name="payeeGroup"][value="EMPLOYEE"]').check({ force: true });
    await page.getByRole("button", { name: "Create draft run" }).first().click();
    opened = await Promise.race([
      page.waitForURL((url) => /^\/payroll\/runs\/(?!new$)[^/]+/.test(url.pathname), { timeout: 60_000 }).then(() => true),
      page.getByText(/regular run already exists for/).first().waitFor({ timeout: 60_000 }).then(() => false),
    ]);
  }
  expect(opened, "a month without a pay run").toBe(true);

  const notice = page.getByTestId("pay-run-ended-contracts");
  await expect(notice).toBeVisible({ timeout: SETTLE });
  await expect(notice).toContainText("left out: contract ended");
  await expect(notice.getByRole("listitem").first()).toContainText(/\(\d+\) · Contract ended \d/);
  if (SHOTS) {
    await page.screenshot({ path: `${SHOTS}/pay-run-left-out.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${SHOTS}/pay-run-left-out-phone.png`, fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
  }

  // The left-out person does not stop the run being calculated.
  // The preparer can't approve their own run, so Calculate all is their main
  // button; for anyone else it sits in the More menu.
  const calculate = page.getByRole("button", { name: "Calculate all", exact: true });
  if (await calculate.isVisible()) {
    await calculate.click();
  } else {
    await page.getByRole("button", { name: "More pay run actions" }).first().click();
    await page.getByRole("menuitem", { name: "Calculate all" }).click();
  }
  await expect(page.getByText(/Calculated \d+ included employees?.*excluded left unchanged/).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/Cannot recalculate/)).toHaveCount(0);
  await expect(notice).toBeVisible();

  // The notice leads to where they can be re-included.
  const runPath = new URL(page.url()).pathname;
  const name = (await notice.getByRole("listitem").first().innerText()).split(" (")[0]!.trim();
  await notice.getByRole("link", { name: "Payslips" }).click();
  await page.waitForURL((url) => url.pathname === `${runPath}/payslips`, { timeout: SETTLE });
  await expect(page.locator("main")).toContainText(name, { timeout: SETTLE });
  await page.getByRole("button", { name: new RegExp(name) }).filter({ hasText: "Excluded" }).first().click();
  await expect(page.getByText(/Contract ended \d/).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Re-include" }).first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pay-run-left-out-payslips.png`, fullPage: true });
  await page.goto(runPath);

  await page.getByRole("button", { name: "More pay run actions" }).first().click();
  await page.getByRole("menuitem", { name: "Delete draft" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete pay run" }).click();
  await page.waitForURL((url) => url.pathname === "/payroll/runs", { timeout: SETTLE });
});
