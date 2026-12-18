import ExcelJS from "exceljs";
import { expect, test, type Page } from "playwright/test";

/**
 * Leave register: everyone with charts and how-often figures, one person by
 * contract year with balances, the signable print statement, the Excel
 * download, and the Bradford bands setting.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 120_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

test("everyone: month-by-month chart, departments and how often", async ({ page }) => {
  test.setTimeout(SETTLE * 3);
  await signIn(page);
  await page.goto("/reports/people/leave-register", { timeout: SETTLE });
  await expect(page.getByRole("heading", { name: "Leave register" })).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("leave-register-filters")).toBeVisible();
  await expect(page.getByTestId("leave-register-period")).toContainText("Everyone");
  await expect(page.getByTestId("leave-monthly-bars")).toBeVisible();
  await expect(page.getByTestId("leave-department-bars")).toBeVisible();
  await expect(page.getByTestId("leave-paid-split")).toBeVisible();
  // The list is grouped by leave type: one labelled heading per type, and the
  // days of each type side by side above it.
  const detail = page.getByTestId("leave-register-detail");
  if (await detail.count()) {
    const groups = detail.getByTestId("leave-type-group");
    await expect(groups.first()).toBeVisible();
    await expect(detail.getByTestId("leave-type-split-item")).toHaveCount(await groups.count());
    await expect(groups.first().getByTestId("leave-type-tag")).toContainText(/\S/);
  }
  // Only some leave types: the chips submit as type filters.
  const firstType = page.getByTestId("leave-register-filters").locator('input[name="type"]').first();
  await firstType.locator("..").click();
  await page.getByRole("button", { name: "Generate report" }).click();
  await page.waitForURL(/type=/, { timeout: SETTLE });
  await expect(page.getByTestId("leave-register-period")).toBeVisible();
});

test("one person: contract year with balances, other periods, print and Excel", async ({ page }) => {
  test.setTimeout(SETTLE * 5);
  await signIn(page);
  await page.goto("/reports/people/leave-register", { timeout: SETTLE });
  const select = page.getByTestId("leave-register-filters").locator('select[name="employee"]');
  // Someone with leave on record if the list shows one, else the first person.
  const withLeave = page.getByTestId("leave-register-detail").locator('a[href*="employee="]').first();
  let employeeId: string;
  if (await withLeave.count()) {
    employeeId = new URL((await withLeave.getAttribute("href"))!, "https://x").searchParams.get("employee")!;
    await select.selectOption(employeeId);
  } else {
    employeeId = (await select.locator("option").nth(1).getAttribute("value"))!;
    await select.selectOption(employeeId);
  }
  await page.waitForURL(new RegExp(`employee=${employeeId}`), { timeout: SETTLE });

  // A person starts on their contract year.
  await expect(page.getByRole("radio", { name: "Contract year" })).toBeChecked({ timeout: SETTLE });
  await expect(page.getByTestId("leave-register-period")).not.toContainText("Everyone");
  const yearSelect = page.locator('select[name="year"]');
  if (await yearSelect.count()) {
    await expect(page.getByTestId("leave-register-period")).toContainText(/Contract year|Leave year/);
  }
  await expect(page.getByTestId("leave-monthly-bars")).toBeVisible();
  await expect(page.getByTestId("leave-absence-timeline")).toBeVisible();

  // Since the contract started.
  await page.getByTestId("leave-register-filters").getByText("Since contract start", { exact: true }).click();
  await page.getByRole("button", { name: "Generate report" }).click();
  await page.waitForURL(/mode=contract/, { timeout: SETTLE });
  await expect(page.getByTestId("leave-register-period")).toContainText("Since the contract started");

  // Any dates.
  await page.getByTestId("leave-register-filters").getByText("Dates", { exact: true }).click();
  await page.locator('input[name="dateFrom"]').fill("2026-01-01");
  await page.locator('input[name="dateTo"]').fill("2026-12-31");
  await page.getByRole("button", { name: "Generate report" }).click();
  await page.waitForURL(/mode=range/, { timeout: SETTLE });
  await expect(page.getByTestId("leave-register-period")).toContainText("2026");

  // The print view is a statement with two signature lines.
  await page.goto(`/reports/people/leave-register/print?employee=${employeeId}&mode=year`, { timeout: SETTLE });
  await expect(page.getByTestId("leave-register-print")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("leave-statement-signatures")).toContainText("For Human Resources");

  // Excel for one person.
  const response = await page.request.get(`/reports/people/leave-register/export?employee=${employeeId}&mode=year&format=xlsx`);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("spreadsheetml");
  expect((await response.body()).byteLength).toBeGreaterThan(2000);
  // The Leave sheet starts with the leave type, so each line says which leave it is.
  const book = new ExcelJS.Workbook();
  await book.xlsx.load((await response.body()) as unknown as ExcelJS.Buffer);
  const sheet = book.getWorksheet("Leave")!;
  let headerRow = 0;
  sheet.eachRow((row, n) => { if (!headerRow && row.getCell(1).value === "Leave type" && row.getCell(2).value === "Paid") headerRow = n; });
  expect(headerRow).toBeGreaterThan(0);
});

test("Absence patterns: HR sets the Bradford bands and goes back to the starting ones", async ({ page }) => {
  test.setTimeout(SETTLE * 3);
  await signIn(page);
  await page.goto("/people/leave/absence-patterns", { timeout: SETTLE });
  const form = page.getByTestId("bradford-bands-form");
  await expect(form).toBeVisible({ timeout: SETTLE });
  await form.locator('input[name="label1"]').fill("Talk soon");
  await form.locator('input[name="upTo1"]').fill("150");
  await form.getByRole("button", { name: "Save bands" }).click();
  await expect(page.getByText(/Bands saved/)).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(form.locator('input[name="label1"]')).toHaveValue("Talk soon", { timeout: SETTLE });
  await expect(form.locator('input[name="upTo1"]')).toHaveValue("150");
  await form.getByRole("button", { name: "Back to the starting bands" }).click();
  await expect(page.getByText(/Bands saved/)).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(form.locator('input[name="label1"]')).toHaveValue("Worth a chat", { timeout: SETTLE });
});
