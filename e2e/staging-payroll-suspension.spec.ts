import { expect, test, type Page } from "playwright/test";

/**
 * No-pay months (owner request, 9 Dec 2026), on STAGING:
 * payroll suspends an employee's pay for two far-future months from the
 * payroll employee page, sees it listed, then resumes it.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_ID ?? "";
const SETTLE = 30_000;

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD || !EMPLOYEE,
  "staging only",
);
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const REASON = `E2E unpaid leave ${Date.now().toString(36)}`;

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

test("payroll suspends two months, then resumes pay", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/payroll/employees/${EMPLOYEE}`);
  const panel = page.getByTestId("payroll-suspension");
  await expect(panel).toBeVisible({ timeout: SETTLE });

  await panel.getByRole("button", { name: "Suspend payroll" }).click();
  await panel.locator("#suspension-from").fill("2031-01");
  await panel.locator("#suspension-to").fill("2031-02");
  await panel.locator("#suspension-reason").fill(REASON);
  await panel.locator("form").getByRole("button", { name: "Suspend payroll" }).click();

  await expect(page.getByText("Payroll suspended for Jan 2031 – Feb 2031").first()).toBeVisible({
    timeout: SETTLE,
  });
  const row = panel.locator("div").filter({ hasText: REASON }).filter({
    has: page.getByRole("button", { name: "Resume pay" }),
  }).last();
  await expect(row).toBeVisible({ timeout: SETTLE });
  await expect(row).toContainText("Jan 2031 – Feb 2031");
  await expect(panel.getByText("Payroll suspended", { exact: true })).toBeVisible();

  await row.getByRole("button", { name: "Resume pay" }).click();
  await expect(page.getByText(/Suspension ended/).first()).toBeVisible({ timeout: SETTLE });
  await expect(panel.getByRole("button", { name: "Resume pay" })).toHaveCount(0, { timeout: SETTLE });
  await expect(panel.getByText(/Earlier suspensions/)).toBeVisible();
});
