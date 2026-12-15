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

test("the admin sees every approval process, its route and the health list", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Approvals", exact: true }).first()).toBeVisible({ timeout: SETTLE });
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

test("the admin edits the vacation route: draft, check, activate, test with a person, then revert", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings/approvals");
  await page.getByTestId("approval-policies").getByRole("button", { name: "Vacation leave", exact: true }).click();
  if (LEAVE_GOVERNED) {
    // Workflow Studio decides leave: the route is shown, not edited here.
    await expect(page.getByRole("button", { name: "Open Workflow Studio" })).toBeVisible({ timeout: SETTLE });
    await expect(page.getByTestId("edit-policy-route")).toHaveCount(0);
    await page.goto("/settings/approvals/leave-vacation");
    await expect(page.locator("main").getByText(/New leave follows the published workflow/).first()).toBeVisible({ timeout: SETTLE });
    await expect(page.locator("main").locator('a[href="/governance/studio"]').first()).toBeVisible();
    await expect(page.getByTestId("save-policy-draft")).toHaveCount(0);
    return;
  }
  await page.getByTestId("edit-policy-route").click();
  await page.waitForURL(/\/settings\/approvals\/leave-vacation$/, { timeout: SETTLE });
  const versions = page.getByTestId("policy-versions");
  await expect(versions).toContainText("Active", { timeout: SETTLE });

  // Add a third step: the level above the supervisor.
  const steps = page.getByTestId("policy-steps").locator("li");
  const before = await steps.count();
  await page.getByRole("button", { name: "Add step" }).click();
  await expect(steps).toHaveCount(before + 1);
  await page.getByLabel(`Step ${before + 1}: who`).selectOption("REPORTING_LINE_MANAGER");
  await expect(page.getByTestId("policy-changes")).toContainText("Added");
  await page.getByPlaceholder("e.g. GM signs off vacation over 10 days").fill("E2E: next level up signs off too");
  await page.getByTestId("save-policy-draft").click();
  await expect(page.getByTestId("activate-policy")).toBeVisible({ timeout: SETTLE });
  await page.getByTestId("activate-policy").click();
  await expect(page.getByText(/is now active/).first()).toBeVisible({ timeout: SETTLE });
  await expect(versions).toContainText("Superseded");
  await expect(versions).toContainText("E2E: next level up signs off too");

  // Test the route with a person.
  const sim = page.getByTestId("policy-simulator").filter({ visible: true }).first();
  await sim.getByLabel("Employee to test with").selectOption({ index: 1 });
  await sim.getByRole("button", { name: "Test" }).click();
  await expect(page.getByTestId("policy-simulation").locator("li")).toHaveCount(before + 1, { timeout: SETTLE });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/approval-route-editor.png`, fullPage: true });

  // Revert to the original route as a new version.
  await page.getByRole("button", { name: "Remove step" }).last().click();
  await expect(page.getByTestId("policy-changes")).toContainText("Removed");
  await page.getByPlaceholder("e.g. GM signs off vacation over 10 days").fill("E2E: back to the original route");
  await page.getByTestId("save-policy-draft").click();
  await expect(page.getByTestId("activate-policy")).toBeVisible({ timeout: SETTLE });
  await page.getByTestId("activate-policy").click();
  await expect(page.getByText(/is now active/).first()).toBeVisible({ timeout: SETTLE });
  await expect(versions).toContainText("E2E: back to the original route");
});

test("the admin schedules an expense route for a later date, then cancels it", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings/approvals/expense-claim");
  await expect(page.getByTestId("policy-versions")).toContainText("Active", { timeout: SETTLE });
  await page.getByLabel("Step 1: who").selectOption("REPORTING_LINE_MANAGER");
  await page.getByTestId("save-policy-draft").click();
  await expect(page.getByTestId("activate-policy")).toBeVisible({ timeout: SETTLE });
  await page.getByLabel("Takes over").selectOption("date");
  await page.getByTestId("activate-policy").click();
  await expect(page.getByTestId("policy-scheduled")).toBeVisible({ timeout: SETTLE });
  await page.getByTestId("policy-scheduled").getByRole("button", { name: "Cancel the schedule" }).click();
  await expect(page.getByTestId("policy-scheduled")).toHaveCount(0, { timeout: SETTLE });
  await expect(page.getByTestId("policy-versions")).toContainText("Discarded");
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
  await expect(page.getByTestId("approval-policy-panel")).toContainText("Maker-checker: whoever created");
});
