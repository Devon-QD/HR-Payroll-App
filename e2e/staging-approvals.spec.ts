import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Approval policies (Settings → Workflows & Approvals) on STAGING, read-only:
 * the admin sees every process with its route and the health list; an
 * employee can't open it. Writes nothing.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  return page;
}

test("the admin sees every approval process, its route and the health list", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings");
  await expect(page.getByText("Workflows & Approvals").first()).toBeVisible({ timeout: SETTLE });
  await page.goto("/settings/approvals");
  const table = page.getByTestId("approval-policies");
  await expect(table).toBeVisible({ timeout: SETTLE });
  for (const name of ["Sick leave", "Vacation leave", "Expense claim", "Employment contract", "Pay run", "Policy sign-off"]) {
    await expect(table.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByTestId("approval-summary")).toContainText("Processes");
  await expect(page.getByRole("heading", { name: /Needs attention/ })).toBeVisible();

  await table.getByRole("button", { name: "Vacation leave", exact: true }).click();
  const panel = page.getByTestId("approval-policy-panel");
  await expect(panel).toBeVisible({ timeout: SETTLE });
  await expect(panel.getByTestId("approval-route").locator("li")).not.toHaveCount(0);
  await expect(panel).toContainText("Nobody approves their own leave.");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/approval-policies-panel.png`, fullPage: true });
  await page.keyboard.press("Escape");

  await page.getByLabel("Module").selectOption("Payroll");
  await expect(table.getByRole("button", { name: "Vacation leave", exact: true })).toHaveCount(0);
  await expect(table.getByRole("button", { name: "Pay run", exact: true })).toBeVisible();
  await page.getByLabel("Module").selectOption("");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/approval-policies.png`, fullPage: true });
});

test("an employee can't open approval policies", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await page.goto("/settings/approvals");
  await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("approval-policies")).toHaveCount(0);
});
