import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * STAGING only (anonymised copy, refreshed every run): a bank account payroll
 * types in waits for another payroll person. Saving the page without touching
 * the account sends nothing; the person who entered it can't approve it; the
 * employee is told; approving puts it in use.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_PAYROLL_APPROVER_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_ID = process.env.E2E_EMPLOYEE_ID ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !APPROVER || !EMPLOYEE || !EMPLOYEE_ID || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });

const SETUP = `/payroll/employees/${EMPLOYEE_ID}`;
const NUMBER = `70${String(Date.now()).slice(-8)}`;
const LAST4 = NUMBER.slice(-4);

async function signIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  return page;
}

const numberBox = (page: Page) => page.locator('input[id^="accountNumber-"]').filter({ visible: true }).first();
const waiting = (page: Page) => page.getByTestId("waiting-bank-change").filter({ visible: true });

async function save(page: Page) {
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(SETUP), { timeout: SETTLE });
  await page.getByRole("button", { name: "Save payroll setup" }).filter({ visible: true }).first().click();
  await saved;
  await expect(page.getByRole("button", { name: "Save payroll setup" }).filter({ visible: true }).first()).toBeEnabled({ timeout: SETTLE });
}

async function enterNumber(page: Page, number: string) {
  await page.goto(SETUP);
  await expect(numberBox(page)).toBeVisible({ timeout: SETTLE });
  await numberBox(page).fill(number);
  await save(page);
  await page.goto(SETUP);
}

test("a new account waits for another payroll person, and the employee is told", async ({ browser }) => {
  const admin = await signIn(browser, ADMIN);
  await admin.goto(SETUP);
  await expect(numberBox(admin)).toBeVisible({ timeout: SETTLE });
  await expect(waiting(admin)).toHaveCount(0);
  const before = await numberBox(admin).inputValue();

  // Nothing touched: nothing to approve.
  await save(admin);
  await admin.goto(SETUP);
  await expect(numberBox(admin)).toHaveValue(before, { timeout: SETTLE });
  await expect(waiting(admin)).toHaveCount(0);

  await enterNumber(admin, NUMBER);
  await expect(waiting(admin)).toContainText(`••••${LAST4}`, { timeout: SETTLE });
  await expect(waiting(admin)).toContainText("Another payroll person has to approve");
  await expect(numberBox(admin)).toHaveValue(before);
  if (SHOTS) await admin.screenshot({ path: `${SHOTS}/bank-second-person-setup.png` });

  // Whoever entered it can't approve it.
  await admin.goto("/payroll/bank-changes");
  const mine = admin.getByTestId("change-request-row").filter({ hasText: `••••${LAST4}`, visible: true });
  await expect(mine).toContainText("You entered this", { timeout: SETTLE });
  await expect(mine.getByRole("button", { name: "Approve and apply" })).toHaveCount(0);

  const employee = await signIn(browser, EMPLOYEE);
  await employee.goto("/me");
  await expect(employee.getByTestId("my-change-requests").filter({ visible: true }).first()).toContainText(`••••${LAST4}`, { timeout: SETTLE });
  await employee.goto("/notifications?view=notifications");
  await expect(employee.getByText("Payroll asked to change your pay account").filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });
});

test("the other payroll person approves it and it is in use", async ({ browser }) => {
  const approver = await signIn(browser, APPROVER);
  await approver.goto("/payroll/bank-changes");
  const row = approver.getByTestId("change-request-row").filter({ hasText: `••••${LAST4}`, visible: true });
  await expect(row).toContainText("Entered by payroll", { timeout: SETTLE });
  await expect(row).toContainText("Now paid to");
  if (SHOTS) await approver.screenshot({ path: `${SHOTS}/bank-second-person-approve.png` });
  await row.getByRole("button", { name: "Approve and apply" }).click();
  await expect(approver.getByText("Approved and applied. The employee has been told.")).toBeVisible({ timeout: SETTLE });
  await approver.goto(SETUP);
  await expect(numberBox(approver)).toHaveValue(NUMBER, { timeout: SETTLE });
  await expect(waiting(approver)).toHaveCount(0);
});

test("the person who entered a change can withdraw it", async ({ browser }) => {
  const admin = await signIn(browser, ADMIN);
  await enterNumber(admin, `${NUMBER}1`);
  await expect(waiting(admin)).toBeVisible({ timeout: SETTLE });
  await waiting(admin).getByRole("button", { name: "Withdraw" }).click();
  await expect(admin.getByText("Change withdrawn.")).toBeVisible({ timeout: SETTLE });
  await admin.goto(SETUP);
  await expect(numberBox(admin)).toHaveValue(NUMBER, { timeout: SETTLE });
  await expect(waiting(admin)).toHaveCount(0);
});
