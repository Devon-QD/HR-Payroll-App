import { expect, test, type Browser, type Page } from "playwright/test";
import { LEAVE_GOVERNED } from "./leave-mode";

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

test("the admin sees each policy as a sentence, and the other sign-offs below", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Approvals", exact: true }).first()).toBeVisible({ timeout: SETTLE });
  await page.goto("/settings/approvals");
  const cards = page.getByTestId("policy-cards");
  for (const kind of ["leave.vacation", "leave.sick", "leave.personal", "expense.claim", "registry.requisition"]) await expect(page.getByTestId(`policy-${kind}`)).toBeVisible({ timeout: SETTLE });
  await expect(cards).toContainText(/approves|acknowledges/);
  const table = page.getByTestId("approval-policies");
  for (const name of ["Employment contract", "Pay run", "Policy sign-off"]) await expect(table.getByRole("button", { name, exact: true })).toBeVisible();
  // One place each: leave and claims are not listed twice.
  for (const name of ["Vacation leave", "Expense claim"]) await expect(table.getByRole("button", { name, exact: true })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/approval-policies.png`, fullPage: true });
});

test("an employee can't open approval policies", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await page.goto("/settings/approvals");
  await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("approval-policies")).toHaveCount(0);
});

test("changing a policy shows what it means for each person before anything is saved", async ({ browser }) => {
  test.skip(!LEAVE_GOVERNED, "leave still goes the earlier way");
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings/approvals/leave.vacation");
  const editor = page.getByTestId("policy-editor");
  await expect(editor).toBeVisible({ timeout: SETTLE });
  const before = await page.getByTestId("policy-sentence").innerText();
  await page.getByRole("button", { name: "Add a step" }).click();
  await expect(page.getByTestId("policy-sentence")).not.toHaveText(before);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/approval-policy-editor.png`, fullPage: true });
  await page.getByRole("button", { name: "Undo my changes" }).click();
  await expect(page.getByTestId("policy-sentence")).toHaveText(before);
});

test("pay run route: maker-checker is on by default, can be tested, and warns when switched off", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings/approvals/payroll-run");
  await expect(page.getByTestId("payroll-route").filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });
  const separate = page.getByTestId("separate-from-preparer").filter({ visible: true }).first();
  await expect(separate).toBeChecked();
  const sim = page.getByTestId("policy-simulator").filter({ visible: true }).first();
  await sim.getByLabel("Employee to test with").selectOption({ index: 1 });
  await sim.getByRole("button", { name: "Test" }).click();
  await expect(page.getByTestId("policy-simulation")).toContainText("Except whoever prepared", { timeout: SETTLE });
  await separate.uncheck();
  await expect(page.getByTestId("policy-check")).toContainText("may also approve");
  // Nothing saved: leaving the page keeps maker-checker on.
  await page.goto("/settings/approvals");
  await page.getByTestId("approval-policies").getByRole("button", { name: "Pay run", exact: true }).click();
  await expect(page.getByTestId("approval-policy-panel")).toContainText("Two people: whoever created");
});
