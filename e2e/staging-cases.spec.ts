import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Disciplinary and grievance cases on STAGING: an employee raises a
 * grievance; an HR officer with case access handles it to an outcome and an
 * appeal; a disciplinary case stays hidden from the employee until HR tells
 * them; the admin (no case access) can't open either. Writes staging data
 * only (in-app notifications, no email).
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const CASES_HR = process.env.E2E_CASES_HR_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !CASES_HR || !PASSWORD, "staging only, needs an HR officer with cases.manage");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });

const STAMP = Date.now().toString().slice(-6);
const GRIEVANCE = `E2E grievance ${STAMP}`;
const DISCIPLINARY = `E2E late arrivals ${STAMP}`;
let grievanceUrl = "";
let disciplinaryUrl = "";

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

test("an employee raises a grievance in confidence", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await page.goto("/cases?new=grievance");
  const form = page.locator("#grievance-form");
  await expect(form).toBeVisible({ timeout: SETTLE });
  await form.getByLabel("What is it about").selectOption("Workload or hours");
  await form.getByLabel("Summary").fill(GRIEVANCE);
  await form.getByLabel("What happened").fill("I have been asked to cover two roles for three months without any change.");
  await page.getByTestId("send-grievance").click();
  await page.waitForURL(/\/cases\/[^/?]+$/, { timeout: SETTLE });
  grievanceUrl = new URL(page.url()).pathname;
  await expect(page.getByTestId("case-timeline")).toContainText("Grievance raised");
  await page.goto("/cases");
  await expect(page.getByTestId("cases-mine")).toContainText(GRIEVANCE);
});

test("HR handles it: shared note, investigation, outcome", async ({ browser }) => {
  const page = await signIn(browser, CASES_HR);
  await page.goto("/cases");
  await expect(page.getByTestId("cases-all")).toContainText(GRIEVANCE, { timeout: SETTLE });
  await page.goto(grievanceUrl);
  // Private note, then a shared one.
  const entry = page.getByTestId("case-add-entry");
  await entry.getByLabel("Details").fill("E2E private: spoke to the line manager.");
  await entry.getByRole("button", { name: "Add to timeline" }).click();
  await expect(page.getByTestId("case-timeline")).toContainText("E2E private", { timeout: SETTLE });
  await entry.getByLabel("Details").fill("E2E shared: we will meet you on Monday.");
  await page.getByTestId("case-entry-shared").check();
  await entry.getByRole("button", { name: "Add to timeline" }).click();
  await expect(page.getByTestId("case-timeline")).toContainText("E2E shared", { timeout: SETTLE });

  await page.getByTestId("case-stage-form").getByLabel("Move to").selectOption("INVESTIGATION");
  await page.getByTestId("case-stage-form").getByRole("button", { name: "Move" }).click();
  await expect(page.getByTestId("case-timeline")).toContainText("Moved to Investigation", { timeout: SETTLE });

  const outcome = page.getByTestId("case-outcome-form");
  await outcome.getByLabel("Outcome").selectOption("PARTLY_UPHELD");
  await outcome.getByLabel("Decision and reasons").fill("The extra duties will end this month and be paid as an acting allowance.");
  await outcome.getByRole("button", { name: "Record outcome" }).click();
  await expect(page.getByTestId("case-outcome")).toContainText("Partly upheld", { timeout: SETTLE });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cases-hr.png`, fullPage: true });
});

test("the employee sees only shared entries and appeals", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await page.goto(grievanceUrl);
  const timeline = page.getByTestId("case-timeline");
  await expect(timeline).toContainText("E2E shared", { timeout: SETTLE });
  await expect(timeline).not.toContainText("E2E private");
  await expect(page.getByTestId("case-outcome")).toContainText("Partly upheld");
  const appeal = page.getByTestId("case-appeal-form");
  await appeal.getByLabel("Why are you appealing?").fill("The allowance does not cover the months already worked.");
  await appeal.getByRole("button", { name: "Appeal the decision" }).click();
  await expect(page.getByText(/Appeal lodged/)).toBeVisible({ timeout: SETTLE });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/cases-employee.png`, fullPage: true });
});

test("HR decides the appeal and the case closes", async ({ browser }) => {
  const page = await signIn(browser, CASES_HR);
  await page.goto(grievanceUrl);
  const decision = page.getByTestId("case-appeal-decision");
  await decision.getByLabel("Appeal result").selectOption("UPHELD");
  await decision.getByLabel("Reasons").fill("The original decision stands; back pay is handled through payroll.");
  await decision.getByRole("button", { name: "Decide appeal and close" }).click();
  await expect(page.getByText(/The case is closed/)).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("case-outcome")).toContainText("Decision stands", { timeout: SETTLE });
});

test("a disciplinary case is hidden from the employee until HR tells them", async ({ browser }) => {
  const employeeName = process.env.E2E_EMPLOYEE_NAME ?? "";
  const hr = await signIn(browser, CASES_HR);
  await hr.goto("/cases");
  await hr.getByTestId("new-case").filter({ visible: true }).first().click();
  const form = hr.locator("#new-case-form");
  const person = form.getByLabel("Employee");
  const options = await person.locator("option").allTextContents();
  const pick = options.find((o) => employeeName && o.startsWith(employeeName)) ?? options[1]!;
  await person.selectOption({ label: pick });
  await form.getByLabel("Category").selectOption("Attendance and timekeeping");
  await form.getByLabel("How serious").selectOption("MINOR");
  await form.getByLabel("Summary").fill(DISCIPLINARY);
  await form.getByLabel("What happened").fill("Arrived after 9:30 on three days in the last two weeks.");
  await hr.getByTestId("save-case").click();
  await hr.waitForURL(/\/cases\/[^/?]+$/, { timeout: SETTLE });
  disciplinaryUrl = new URL(hr.url()).pathname;

  // Only check hiding when the case is about the test employee.
  if (employeeName && pick.startsWith(employeeName)) {
    const employee = await signIn(browser, EMPLOYEE);
    await expectNotFound(employee, disciplinaryUrl);
    await hr.getByTestId("case-notify-form").getByLabel("Message to the employee").fill("We need to talk about timekeeping. Please come to HR on Monday at 10.");
    await hr.getByTestId("case-notify-form").getByRole("button", { name: "Tell the employee" }).click();
    await expect(hr.getByText(/has been told/)).toBeVisible({ timeout: SETTLE });
    await employee.goto(disciplinaryUrl);
    await expect(employee.getByTestId("case-timeline")).toContainText("timekeeping", { timeout: SETTLE });
  }

  const outcome = hr.getByTestId("case-outcome-form");
  await outcome.getByLabel("Outcome").selectOption("VERBAL_WARNING");
  await expect(outcome.getByLabel("Warning live until")).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await outcome.getByLabel("Decision and reasons").fill("A verbal warning for lateness, live for six months.");
  await outcome.getByRole("button", { name: "Record outcome" }).click();
  await expect(hr.getByTestId("case-outcome")).toContainText("Live until", { timeout: SETTLE });
  await hr.goto("/cases?view=warnings");
  await expect(hr.getByTestId("cases-all")).toContainText(DISCIPLINARY);
});

test("the admin without case access sees no Cases and can't open one", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Cases", exact: true })).toHaveCount(0);
  await expectNotFound(page, grievanceUrl);
  await expectNotFound(page, disciplinaryUrl);
});
