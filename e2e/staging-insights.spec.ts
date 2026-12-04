import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * People and payroll insights on STAGING (read-only): the admin opens it from
 * Reports, sees the figures and charts, hovers a month for its values and
 * opens a table view; an employee without reports access can't open it.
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

test("the admin opens insights from Reports and reads the trends", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/reports");
  await page.getByTestId("insights-link").filter({ visible: true }).first().click();
  await page.waitForURL(/\/reports\/insights$/, { timeout: SETTLE });
  const insights = page.getByTestId("insights").filter({ visible: true }).first();
  await expect(insights).toBeVisible({ timeout: SETTLE });
  await expect(insights.getByTestId("insights-stat")).toHaveCount(4);
  await expect(insights.getByTestId("insights-stat").first()).toContainText(/Headcount now\s*\d+/);
  await expect(insights.getByTestId("insights-payroll")).toBeVisible();

  // Hover a month: the tooltip lists both series.
  const chart = insights.getByTestId("insights-starters-leavers");
  await chart.locator("svg rect[tabindex='0']").last().hover();
  await expect(chart.getByRole("status")).toContainText("Starters");
  await expect(chart.getByRole("status")).toContainText("Leavers");

  // Every chart has a table view.
  await insights.getByTestId("insights-headcount").getByText("Show as table").click();
  await expect(insights.getByTestId("insights-headcount").locator("table tbody tr")).toHaveCount(12);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/insights.png`, fullPage: true });
});

test("an employee without reports access can't open insights", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await page.goto("/reports/insights");
  await expect(page.getByTestId("insights")).toHaveCount(0);
});
