import { expect, test, type Page } from "playwright/test";

/**
 * The employee's Today card, Getting started and a payslip explained, on
 * STAGING. It only looks: the one thing saved is which welcome steps the
 * test employee has opened.
 */
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(EMPLOYEE);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

/** The same page on a computer and on a phone; the phone must not scroll sideways. */
async function shots(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/employee-today-${name}.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/employee-today-${name}-phone.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
}

test("Today greets the employee and leads to what they came for", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  await page.goto("/me");
  const today = page.getByTestId("my-today");
  await expect(today).toBeVisible({ timeout: SETTLE });
  await expect(today).toContainText(/Nothing needs you today|needs? you/);
  for (const name of ["Ask for leave", "My payslips", "My details", "Ask for help"]) {
    await expect(today.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await shots(page, "today");
  await today.getByRole("button", { name: "Ask for leave", exact: true }).click();
  await page.waitForURL(/\/me\/leave\/new/, { timeout: SETTLE });
});

test("Getting started comes back from Guides, ticks what was opened, and can be put away", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto("/guides#getting-started");
  await page.getByRole("link", { name: /Go to Getting started/ }).click();
  await page.waitForURL(/\/me\?start=1/, { timeout: SETTLE });
  const card = page.getByTestId("getting-started");
  await expect(card).toBeVisible({ timeout: SETTLE });
  await shots(page, "getting-started");

  const payslip = card.locator('[data-step="payslip"]');
  if ((await payslip.getAttribute("data-done")) === null) {
    await payslip.getByRole("button", { name: /Show me/ }).click();
    await page.waitForURL(/\/guides#read-payslip$/, { timeout: SETTLE });
    await page.goto("/me?start=1");
  }
  await expect(payslip).toHaveAttribute("data-done", "true", { timeout: SETTLE });
  await card.getByRole("button", { name: /Skip for now|Close/ }).click();
  await page.waitForURL(/\/me$/, { timeout: SETTLE });
  await expect(page.getByTestId("my-today")).toBeVisible({ timeout: SETTLE });
  await expect(card).toHaveCount(0);
});

test("a payslip says what each line means and what changed", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  await page.goto("/me/payslips");
  const first = page.locator('a[href*="/me/payslip?payslipId="]').filter({ visible: true }).first();
  await expect(first).toBeVisible({ timeout: SETTLE });
  await page.goto((await first.getAttribute("href"))!);
  const lines = page.getByTestId("payslip-lines");
  await lines.locator("summary").click();
  await expect(lines).toContainText("Net pay");
  await expect(lines).toContainText("Income tax taken from each pay");
  const changes = page.getByTestId("payslip-changes");
  if (await changes.count()) await changes.locator("summary").click();
  await shots(page, "payslip");
});
