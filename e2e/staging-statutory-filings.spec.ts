import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Statutory filings on STAGING (5 Dec 2026): employer filing details, the
 * TD4 annual return (e-Tax file layout per IRD: 27 fields, no header row, no
 * quotes) and the NIS monthly return (NI 184 / NI 187). Writes only the
 * staging organisation's employer filing details.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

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

test("employer filing details, TD4 annual return and NIS monthly return", async ({ browser }) => {
  const page = await signIn(browser);

  // Employer filing details: a bad PAYE number is refused and what was typed stays.
  await page.goto("/payroll/settings/filing");
  await page.getByTestId("filing-bir").fill("9999990");
  await page.getByTestId("filing-paye").fill("12345");
  await page.getByTestId("filing-nis").fill("E2E-123456");
  await page.getByTestId("filing-address").fill("1 Test Street, Port of Spain");
  await page.getByTestId("employer-filing-form").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/PYE- followed by 8 characters/)).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("filing-bir")).toHaveValue("9999990");
  await page.getByTestId("filing-paye").fill("PYE-12345678");
  await page.getByTestId("employer-filing-form").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Employer filing details saved.").first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.getByTestId("filing-bir")).toHaveValue("0009999990", { timeout: SETTLE });
  await expect(page.getByTestId("filing-paye")).toHaveValue("PYE-12345678");

  // TD4 annual return.
  await page.goto("/reports/payroll/td4?year=2026");
  await expect(page.getByTestId("td4-summary").first()).toBeVisible({ timeout: SETTLE });
  const td4Rows = await page.getByTestId("td4-table").first().locator("tbody tr").count();
  expect(td4Rows).toBeGreaterThan(0);
  const issues = await page.getByTestId("td4-issues").first().locator("li").count().catch(() => 0);
  console.log(`statutory: TD4 2026 has ${td4Rows} employees; ${issues} things to fix flagged`);

  const etax = await page.request.get("/reports/payroll/td4/etax?year=2026");
  expect(etax.ok()).toBe(true);
  const body = await etax.text();
  const lines = body.split("\r\n").filter(Boolean);
  expect(lines).toHaveLength(td4Rows);
  expect(body).not.toContain('"');
  for (const line of lines) {
    const fields = line.split(",");
    expect(fields).toHaveLength(27);
    expect(fields[0]).toBe("2026");
    expect(fields[1]).toBe("0009999990");
    expect(fields[2]).toBe("PYE-12345678");
    expect(fields[26]).toBe("Income");
  }
  const merge = await page.request.get("/reports/payroll/td4/merge?year=2026");
  expect((await merge.text()).split("\r\n")[0]).toMatch(/^IncomeYear,EmployerBIRNumber,/);

  await page.goto("/reports/payroll/td4/print?year=2026");
  await expect(page.getByTestId("td4-statement").first()).toBeVisible({ timeout: SETTLE });

  // NIS monthly return.
  await page.goto("/reports/payroll/nis-return");
  await expect(page.getByTestId("ni184-table").first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("ni187-summary").first()).toBeVisible();
  const niRows = await page.getByTestId("ni184-table").first().locator("tbody tr").count();
  expect(niRows).toBeGreaterThan(0);
  console.log(`statutory: NI 184 has ${niRows} lines for the latest month`);
  const csv = await page.request.get("/reports/payroll/nis-return/export");
  expect(csv.ok()).toBe(true);
  expect(await csv.text()).toContain("NI number");
  await page.goto("/reports/payroll/nis-return/print");
  await expect(page.getByTestId("ni184-table").first()).toBeVisible({ timeout: SETTLE });

  // Both appear on the reports hub.
  await page.goto("/reports");
  await expect(page.getByText("TD4 and annual return").filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByText("NIS monthly return (NI 184 / NI 187)").filter({ visible: true }).first()).toBeVisible();
});
