import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * TD4 phase A on STAGING: pay item TD4 fields, the "did we pay them before?"
 * answers, and weeks counted from when we started paying. Writes only the
 * staging organisation's TD4 pay item setting and one answer.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const SHOTS = process.env.E2E_SCREENSHOT_DIR ?? "/out";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  return page;
}

test("TD4 pay items, start-date answers and weeks employed", async ({ browser }) => {
  const page = await signIn(browser);

  // Pay items: base salary is fixed; saving confirms every item.
  await page.goto("/payroll/settings/td4");
  await expect(page.getByTestId("td4-pay-items-form")).toBeVisible({ timeout: SETTLE });
  const items = await page.getByTestId("td4-pay-item").count();
  expect(items).toBeGreaterThan(1);
  await expect(page.getByTestId("td4-pay-item").filter({ hasText: "Base salary" }).first()).toContainText("Always remuneration");
  await page.screenshot({ path: `${SHOTS}/td4-pay-items.png`, fullPage: true }).catch(() => undefined);

  // TD4 before saving: weeks and gross per employee.
  await page.goto("/reports/payroll/td4?year=2026");
  await expect(page.getByTestId("td4-summary").first()).toBeVisible({ timeout: SETTLE });
  const grossBefore = await page.getByTestId("td4-summary").first().innerText();

  await page.goto("/payroll/settings/td4");
  await page.getByTestId("td4-pay-items-save").click();
  await expect(page.getByText("TD4 pay items saved.").first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.getByTestId("td4-pay-items-unconfirmed")).toHaveCount(0, { timeout: SETTLE });

  // Saving the defaults changes no figures.
  await page.goto("/reports/payroll/td4?year=2026");
  await expect(page.getByTestId("td4-summary").first()).toBeVisible({ timeout: SETTLE });
  expect(await page.getByTestId("td4-summary").first().innerText()).toBe(grossBefore);

  // Start-date questions: answer "No, new to us" for the first open one.
  const questions = page.getByTestId("td4-start-question");
  const count = await questions.count();
  console.log(`td4: ${items} pay items; ${count} start-date questions`);
  if (count === 0) return;
  const row = questions.first();
  const noButton = row.getByTestId("td4-answer-no");
  if (await noButton.isEnabled()) {
    await noButton.click();
    await expect(page.getByText(/covers EdgeConnect pay only/).first()).toBeVisible({ timeout: SETTLE });
  }
  await expect(questions.first()).toContainText("No: EdgeConnect pay only", { timeout: SETTLE });
  await expect(questions.first()).toContainText("Weeks counted from");
  await page.screenshot({ path: `${SHOTS}/td4-return.png`, fullPage: true }).catch(() => undefined);

  // The e-Tax file still has one line per employee and 27 fields.
  const rows = await page.getByTestId("td4-table").first().locator("tbody tr").count();
  const etax = await page.request.get("/reports/payroll/td4/etax?year=2026");
  expect(etax.ok()).toBe(true);
  const lines = (await etax.text()).split("\r\n").filter(Boolean);
  expect(lines).toHaveLength(rows);
  for (const line of lines) expect(line.split(",")).toHaveLength(27);
});

test("TD4 employee page: every figure opens the months and payslips behind it", async ({ browser }) => {
  const page = await signIn(browser);
  await page.goto("/reports/payroll/td4?year=2026");
  const link = page.getByTestId("td4-employee-link").first();
  await expect(link).toBeVisible({ timeout: SETTLE });
  await link.click();
  await expect(page.getByTestId("td4-employee-detail")).toBeVisible({ timeout: SETTLE });
  const months = await page.getByTestId("td4-month-row").count();
  expect(months).toBeGreaterThan(0);
  await expect(page.getByTestId("td4-tie-out")).toContainText("Matches the year-end payroll report");

  // Opening a figure lists months that open their payslip.
  await page.getByTestId("td4-field-gross").locator("summary").click();
  const monthLink = page.getByTestId("td4-field-gross").locator("a").first();
  await expect(monthLink).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/td4-employee.png`, fullPage: true }).catch(() => undefined);
  const href = await monthLink.getAttribute("href");
  expect(href).toMatch(/^\/payroll\/runs\/[^/]+\/payslips\/[^/]+$/);
  const payslip = await page.request.get(href!);
  expect(payslip.ok()).toBe(true);
  console.log(`td4: employee page has ${months} months`);
});
