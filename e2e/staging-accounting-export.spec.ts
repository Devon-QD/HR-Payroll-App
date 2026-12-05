import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Accounting export on STAGING (5 Dec 2026): account mapping (Payroll →
 * Settings → Accounting export) and the payroll journal report with its
 * CSV, QuickBooks Online and Xero files. Writes only the staging
 * organisation's account mapping, and puts the defaults back at the end.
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

function cents(value: string) {
  return Math.round(Number(value.replaceAll('"', "") || "0") * 100);
}

test("account mapping and the payroll journal in three import formats", async ({ browser }) => {
  const page = await signIn(browser);
  const form = page.getByTestId("accounting-export-form");

  // A blank account name is refused and what was typed stays.
  await page.goto("/payroll/settings/accounting");
  await page.getByTestId("account-allowances-code").fill("5010");
  await page.getByTestId("account-allowances-name").fill("");
  await page.getByTestId("accounting-export-save").click();
  await expect(page.getByText("Enter the account name.").first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("account-allowances-code")).toHaveValue("5010");

  // Map allowances and a credit-union rule, split by department.
  await page.getByTestId("account-allowances-name").fill("Allowances expense");
  await page.getByTestId("rule-0-match").fill("Credit Union");
  await page.getByTestId("rule-0-code").fill("2150");
  await page.getByTestId("rule-0-name").fill("Credit union payable");
  await page.getByTestId("split-by-department").first().check();
  await page.getByTestId("accounting-export-save").click();
  await expect(page.getByText("Account mapping saved.").first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.getByTestId("account-allowances-code")).toHaveValue("5010", { timeout: SETTLE });
  await expect(page.getByTestId("split-by-department")).toBeChecked();

  // The latest month's journal balances.
  await page.goto("/reports/payroll/journal");
  await expect(page.getByTestId("journal-table").first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("journal-balanced").first()).toBeVisible();
  const lineCount = await page.getByTestId("journal-table").first().locator("tbody tr").count();
  const meta = (await page.getByTestId("journal-meta").first().textContent()) ?? "";
  console.log(`accounting: latest month journal has ${lineCount} lines (${meta.trim()})`);
  expect(lineCount).toBeGreaterThan(3);
  const href = (await page.getByTestId("journal-download-generic").first().getAttribute("href")) ?? "";
  const query = href.split("?")[1].replace(/&format=.*/, "");

  // Plain CSV: debits equal credits, allowances on their own account, cost centres on expenses.
  const generic = await (await page.request.get(`/reports/payroll/journal/export?${query}&format=generic`)).text();
  const rows = generic.trim().split("\n").slice(1).map((row) => row.split('","').map((cell) => cell.replaceAll('"', "")));
  const debit = rows.reduce((sum, row) => sum + cents(row[5]), 0);
  const credit = rows.reduce((sum, row) => sum + cents(row[6]), 0);
  expect(debit).toBe(credit);
  expect(debit).toBeGreaterThan(0);
  expect(rows.some((row) => row[2] === "5010")).toBe(true);
  expect(rows.filter((row) => row[2] === "2100").every((row) => row[4] === "")).toBe(true);
  expect(rows.filter((row) => row[2] === "5000").every((row) => row[4] !== "")).toBe(true);

  // QuickBooks: account names, Class column.
  const qbo = await (await page.request.get(`/reports/payroll/journal/export?${query}&format=quickbooks`)).text();
  expect(qbo.split("\n")[0]).toBe('"Journal No","Journal Date","Account","Debits","Credits","Description","Name","Location","Class"');
  expect(qbo).toContain('"Allowances expense"');

  // Xero: signed amounts sum to zero.
  const xero = await (await page.request.get(`/reports/payroll/journal/export?${query}&format=xero`)).text();
  const xeroRows = xero.trim().split("\n").slice(1);
  expect(xeroRows.reduce((sum, row) => sum + cents(row.split(",")[5]), 0)).toBe(0);

  // One pay run on its own, as linked from the pay run page.
  const runOption = page.getByTestId("journal-run").first().locator("option").nth(1);
  const runId = await runOption.getAttribute("value");
  expect(runId).toBeTruthy();
  await page.goto(`/reports/payroll/journal?run=${runId}`);
  await expect(page.getByTestId("journal-balanced").first()).toBeVisible({ timeout: SETTLE });

  // On the reports hub.
  await page.goto("/reports");
  await expect(page.getByText("Payroll journal (accounting export)").filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });

  // Put the defaults back.
  await page.goto("/payroll/settings/accounting");
  await page.getByTestId("account-allowances-code").fill("5000");
  await page.getByTestId("account-allowances-name").fill("Salary expense");
  await page.getByTestId("rule-0-match").fill("");
  await page.getByTestId("rule-0-code").fill("");
  await page.getByTestId("rule-0-name").fill("");
  await page.getByTestId("split-by-department").uncheck();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Account mapping saved.").first()).toBeVisible({ timeout: SETTLE });
});
