import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Expense claims on STAGING: HR adds a category; an employee claims with a
 * receipt; an approver (HR) approves; the claim waits for payroll. Writes
 * staging data only.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });

// 1×1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
let runPath = "";
const CATEGORY = `E2E Fuel ${Date.now().toString().slice(-6)}`;

async function expectNotFound(page: Page, url: string) {
  await page.goto(url);
  await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
}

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

test("HR adds a category with a limit", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/payroll/expenses");
  await page.getByRole("button", { name: "Add category" }).click();
  await page.getByLabel("Name").fill(CATEGORY);
  await page.getByLabel(/Limit per claim/).fill("300");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("expense-categories")).toContainText(CATEGORY, { timeout: SETTLE });
});

test("an employee claims with a receipt; over the limit is refused", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await page.goto("/me/expenses");
  await page.getByTestId("new-expense-claim").click();
  await page.getByLabel("Category").selectOption({ label: `${CATEGORY} (up to 300.00)` });
  await page.getByLabel("Amount").fill("450");
  await expect(page.getByText(/limited to 300\.00/)).toBeVisible();
  await page.getByLabel("Amount").fill("125.50");
  await page.getByLabel("What was it for?").fill("E2E fuel for the site visit");
  await page.locator('input[name="receipt"]').setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText(/sent for approval/)).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("expenses-mine")).toContainText("E2E fuel for the site visit");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/expenses-employee.png`, fullPage: true });
});

test("an employee deletes a claim made in error", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await page.goto("/me/expenses");
  await page.getByTestId("new-expense-claim").click();
  await page.getByLabel("Category").selectOption({ label: `${CATEGORY} (up to 300.00)` });
  await page.getByLabel("Amount").fill("12.00");
  await page.getByLabel("What was it for?").fill("E2E entered twice by mistake");
  await page.locator('input[name="receipt"]').setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText(/sent for approval/)).toBeVisible({ timeout: SETTLE });
  await page.getByTestId("expenses-mine").getByRole("link").filter({ hasText: "E2E entered twice by mistake" }).first().click();
  await page.waitForURL(/\/expenses\/[^/]+$/, { timeout: SETTLE });
  const url = new URL(page.url()).pathname;
  await page.getByTestId("delete-expense").click();
  await page.getByTestId("delete-expense-form").getByLabel(/Why delete/).fill("Entered twice by mistake");
  await page.getByTestId("delete-expense-form").getByRole("button", { name: "Delete claim" }).click();
  await page.waitForURL(/\/me\/expenses$/, { timeout: SETTLE });
  await expect(page.getByTestId("expenses-mine")).not.toContainText("E2E entered twice by mistake");
  await expectNotFound(page, url);
});

test("the claim is in the approver's To do list", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/notifications?type=expense");
  await expect(page.getByTestId("todo-panel").filter({ visible: true }).first()).toContainText("E2E fuel for the site visit", { timeout: SETTLE });
});

test("the approver approves; it waits for payroll", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/payroll/expenses");
  const row = page.getByTestId("expenses-to-approve").getByRole("link").filter({ hasText: "E2E fuel for the site visit" }).first();
  await expect(row).toBeVisible({ timeout: SETTLE });
  await row.click();
  await expect(page.getByTestId("expense-claim-details")).toContainText("125.50");
  const receipt = page.getByRole("link", { name: /receipt/i }).first();
  const href = await receipt.getAttribute("href");
  const response = await page.request.get(href!);
  expect(response.status()).toBe(200);
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(/approved\./)).toBeVisible({ timeout: SETTLE });
  await page.goto("/payroll/expenses");
  await expect(page.getByTestId("expenses-payroll")).toContainText("E2E fuel for the site visit", { timeout: SETTLE });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/expenses-admin.png`, fullPage: true });
});

test("payroll adds it to a draft pay run as a tax-free line", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  const now = new Date();
  const periodKey = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  await page.goto("/payroll/runs/new");
  await page.locator("#periodKey").fill(periodKey);
  await page.locator('input[name="payeeGroup"][value="EMPLOYEE"]').check({ force: true });
  await page.getByRole("button", { name: "Create draft run" }).first().click();
  // Staging is a copy of production: this month may already have a run
  // (for example one HR started there). Then open that one instead.
  const exists = page.getByText(/regular run already exists for .* \((PAY-\d+)\)/).first();
  const opened = await Promise.race([
    page.waitForURL((url) => /^\/payroll\/runs\/(?!new$)[^/]+/.test(url.pathname), { timeout: 60_000 }).then(() => true),
    exists.waitFor({ timeout: 60_000 }).then(() => false),
  ]);
  if (!opened) {
    const runNumber = ((await exists.textContent()) ?? "").match(/\((PAY-\d+)\)/)?.[1] ?? "";
    await page.goto("/payroll/runs");
    await page.getByRole("link", { name: new RegExp(runNumber) }).first().click();
    await page.waitForURL((url) => /^\/payroll\/runs\/(?!new$)[^/]+/.test(url.pathname), { timeout: SETTLE });
  }
  runPath = new URL(page.url()).pathname;
  const add = page.getByTestId("add-expenses-to-pay-run");
  await expect(add).toBeVisible({ timeout: SETTLE });
  await add.click();
  await expect(page.getByText(/expense claims? added to/)).toBeVisible({ timeout: 60_000 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/expenses-pay-run.png`, fullPage: true });
  await page.goto("/payroll/expenses");
  const row = page.getByTestId("expenses-payroll").getByRole("link").filter({ hasText: "E2E fuel for the site visit" }).first();
  await expect(row).toContainText("In a pay run", { timeout: SETTLE });
});

test("deleting the draft pay run puts the claim back to waiting for payroll", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/payroll/expenses");
  const row = page.getByTestId("expenses-payroll").getByRole("link").filter({ hasText: "E2E fuel for the site visit" }).first();
  await expect(row).toContainText("In a pay run", { timeout: SETTLE });
  // Open the draft run the claim is on (staging only: the run is a test run).
  expect(runPath).toMatch(/^\/payroll\/runs\//);
  await page.goto(runPath);
  await page.getByRole("button", { name: "More pay run actions" }).first().click();
  await page.getByRole("menuitem", { name: "Delete draft" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete pay run" }).click();
  await page.waitForURL((url) => url.pathname === "/payroll/runs", { timeout: SETTLE });
  await page.goto("/payroll/expenses");
  const again = page.getByTestId("expenses-payroll").getByRole("link").filter({ hasText: "E2E fuel for the site visit" }).first();
  await expect(again).toContainText("Approved", { timeout: SETTLE });
});

test("a signed-out visitor cannot open a receipt", async ({ request }) => {
  const response = await request.get("/expenses/does-not-exist/receipt", { maxRedirects: 0 });
  expect([302, 303, 307, 401, 404]).toContain(response.status());
});

test("Expenses lives in Payroll and My Profile; the old address redirects", async ({ browser }) => {
  const admin = await signIn(browser, ADMIN);
  await admin.goto("/expenses");
  await admin.waitForURL(/\/payroll\/expenses$/, { timeout: SETTLE });
  await expect(admin.getByRole("link", { name: "Expenses", exact: true }).first()).toBeVisible();
  const employee = await signIn(browser, EMPLOYEE);
  await employee.goto("/expenses");
  await employee.waitForURL(/\/me\/expenses$/, { timeout: SETTLE });
  await expect(employee.getByTestId("new-expense-claim").filter({ visible: true }).first()).toBeVisible();
});
