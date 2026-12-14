import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Switching leave to the governance workflows, against STAGING ONLY, on a
 * freshly refreshed copy. Not in the default list: it changes how leave is
 * routed while it runs, and switches back at the end.
 *   E2E_SPECS=e2e/staging-governance-switch.spec.ts deploy/staging/run-e2e.sh
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const env = (name: string) => process.env[name] ?? "";
const ADMIN = env("E2E_ADMIN_EMAIL"), EMPLOYEE = env("E2E_EMPLOYEE_EMAIL"), APPROVER = env("E2E_APPROVER_EMAIL"), HR = env("E2E_HR_EMAIL");
const SHOTS = env("E2E_BASELINE_DIR");
const SETTLE = 45_000;
test.skip(!/:3443\b/.test(BASE) || !ADMIN || !EMPLOYEE || !APPROVER || !HR, "runs against staging (:3443) only");
test.use({ ignoreHTTPSErrors: true });
test.describe.configure({ mode: "serial", timeout: 240_000 });

const main = (page: Page) => page.locator("main");
const shot = (page: Page, name: string) => (SHOTS ? page.screenshot({ path: `${SHOTS}/switch-${name}.png`, fullPage: true }) : null);
const errors: string[] = [];

async function as(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE, viewport: { width: 1440, height: 1000 } })).newPage();
  page.setDefaultTimeout(30_000);
  page.on("pageerror", (e) => errors.push(`${email}: ${e.message}`));
  await page.goto("/login");
  await page.locator('input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(env("E2E_PASSWORD"));
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"));
  return page;
}

/** The nth ordinary working day from 120 days ahead. */
function workday(n: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 120);
  for (;;) {
    if (d.getUTCDay() === 3 && n-- === 0) return d.toISOString().slice(0, 10);
    d.setUTCDate(d.getUTCDate() + 1);
  }
}

async function apply(page: Page, n: number): Promise<string> {
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  await form.getByRole("button", { name: /Personal Leave/ }).click();
  await form.getByRole("button", { name: "Continue" }).click();
  await form.getByLabel("Start date").fill(workday(n));
  await form.getByLabel("End date").fill(workday(n));
  const review = form.getByRole("heading", { name: /review & submit/i });
  for (let i = 0; i < 6 && !(await review.isVisible().catch(() => false)); i += 1) {
    await form.getByRole("button", { name: "Continue" }).click();
    await page.waitForTimeout(700);
  }
  await page.getByRole("button", { name: "Submit request" }).click();
  await page.waitForURL(/\/people\/leave\/(?!new)[a-z0-9]{10,}$/);
  return new URL(page.url()).pathname;
}

async function sign(page: Page, path: string, name: RegExp) {
  await page.goto(path);
  const button = page.getByTestId("governed-decision").getByRole("button", { name });
  await button.click();
  await expect(button).toBeHidden({ timeout: SETTLE });
}

/** Both steps of the earlier process. */
async function finishEarlier(browser: Browser, path: string) {
  for (const who of [APPROVER, HR]) {
    const page = await as(browser, who);
    await page.goto(path);
    await expect(page.getByTestId("governed-decision")).toHaveCount(0);
    const button = page.getByRole("button", { name: /^(Approve|Confirm \(HR\))$/ });
    await button.click();
    await expect(button).toHaveCount(0, { timeout: SETTLE });
    if (who === HR) await expect(main(page)).toContainText(/Approved/);
    await page.context().close();
  }
}

async function finishGoverned(browser: Browser, path: string, name: string) {
  const officer = await as(browser, APPROVER);
  await officer.goto("/people/leave/approvals");
  await expect(officer.locator(`a[href^="${path}"]`).first()).toBeAttached();
  await sign(officer, path, /^(approve|recommend)/i);
  await officer.context().close();
  const hr = await as(browser, HR);
  await sign(hr, path, /^(approve|confirm|verify|acknowledge|process|complete)/i);
  await expect(main(hr)).toContainText(/Approved/);
  await shot(hr, name);
  await hr.context().close();
}

let early = "", late = "", open = "";

test("a request opened before the switch", async ({ browser }) => {
  const employee = await as(browser, EMPLOYEE);
  early = await apply(employee, 0);
  await expect(employee.getByTestId("workflow-route").last()).toBeVisible();
  await employee.context().close();
});

test("workflows are made, every route compared, and leave switched", async ({ browser }) => {
  const page = await as(browser, ADMIN);
  await page.goto("/governance/settings");
  const panel = page.getByTestId("activation");
  await panel.getByRole("button", { name: "Make workflows" }).click();
  await expect(panel).toContainText("Change them in Workflow Studio", { timeout: SETTLE });
  await panel.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(panel).toContainText(/\d+ of \d+ routes are exactly the same/, { timeout: SETTLE });
  const [line, same, total] = (await panel.innerText()).match(/(\d+) of (\d+) routes[^\n]*/) ?? [];
  console.log(line);
  // The live data holds one vacation approver set by hand, which the comparison is right to list.
  expect(Number(total) - Number(same)).toBeLessThanOrEqual(1);
  if (same !== total) await panel.getByRole("checkbox", { name: /I have read the 1 route/ }).check();
  await shot(page, "compare");
  await panel.getByLabel("Reason").fill("Staging trial of the switch");
  await panel.getByRole("button", { name: "Use for new leave requests" }).click();
  await expect(page.getByText("Leave uses these workflows")).toBeVisible({ timeout: SETTLE });
  await page.goto("/governance/studio");
  await expect(main(page)).toContainText("Live, version 1");
  await shot(page, "studio");

  // Absence notices need their own workflow before anyone is offered them.
  await page.goto("/governance/studio");
  await page.getByRole("button", { name: "New workflow" }).first().click();
  await page.getByLabel("Name").fill("Absence notice");
  await page.getByText("Absence notice", { exact: true }).last().click();
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.waitForURL(/studio\/[a-z0-9]{10,}/);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByLabel("What changed").fill("First version");
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByRole("button", { name: "Publish now" })).toBeHidden({ timeout: SETTLE });
  await page.getByRole("tab", { name: "Rules" }).click();
  await page.getByLabel("Kind of request").selectOption("leave.notice");
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(main(page)).toContainText("Absence notices for", { timeout: SETTLE });
  await page.context().close();
});

test("the settings pages say Workflow Studio decides leave now", async ({ browser }) => {
  const page = await as(browser, ADMIN);
  for (const path of ["/settings/approvals", "/settings/approvals/leave-vacation", "/people/leave/workflow"]) {
    await page.goto(path);
    await expect(main(page).getByText(/New leave follows the published workflow/).first()).toBeVisible({ timeout: SETTLE });
    await expect(main(page).locator('a[href="/governance/studio"]').first()).toBeVisible();
    await shot(page, path.slice(1).replaceAll("/", "-"));
  }
  await expect(page.getByTestId("leave-routes").getByText("View", { exact: false }).first()).toBeVisible();
  await page.goto("/people/leave/workflow/routing");
  await expect(main(page).locator('a[href="/governance/relationships"]').first()).toBeVisible({ timeout: SETTLE });
  await page.goto("/people/leave/cover");
  await expect(page.getByTestId("leave-away-limit")).toBeVisible({ timeout: SETTLE });
  await expect(main(page).getByText(/nothing here\s+stops or warns/)).toHaveCount(0);
  await page.context().close();
});

test("a new request follows the new workflow and the earlier one finishes where it began", async ({ browser }) => {
  const employee = await as(browser, EMPLOYEE);
  late = await apply(employee, 1);
  await finishGoverned(browser, late, "new-request");
  await finishEarlier(browser, early);
  await employee.goto(late);
  await expect(main(employee)).toContainText(/Approved/);
  await employee.context().close();
});

test("an absence notice is acknowledged by the officer and recorded by HR", async ({ browser }) => {
  const employee = await as(browser, EMPLOYEE);
  await employee.goto("/me/leave/absent");
  const form = employee.getByTestId("absence-form");
  await expect(async () => {
    await form.getByLabel("Reason").selectOption("");
    await form.getByLabel("Reason").selectOption("SICK");
    await expect(form.getByRole("button", { name: "Send notice" })).toBeEnabled({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await form.getByRole("button", { name: "Send notice" }).click();
  await employee.waitForURL(/\/people\/leave\/absences\/(?!new)[a-z0-9]{10,}/);
  const path = new URL(employee.url()).pathname;
  const officer = await as(browser, APPROVER);
  await officer.goto("/people/leave/approvals");
  await expect(officer.locator(`a[href^="${path}"]`).first()).toBeAttached();
  await sign(officer, path, /^acknowledge/i);
  const hr = await as(browser, HR);
  await sign(hr, path, /^(process|mark|complete|record)/i);
  await expect(main(hr)).toContainText("Received");
  await shot(hr, "absence");
  for (const p of [employee, officer, hr]) await p.context().close();
});

test("switching back leaves open requests where they are", async ({ browser }) => {
  const employee = await as(browser, EMPLOYEE);
  open = await apply(employee, 2);
  const page = await as(browser, ADMIN);
  await page.goto("/governance/settings");
  const panel = page.getByTestId("activation");
  await panel.getByLabel("Reason").fill("End of the staging trial");
  await panel.getByRole("button", { name: "Go back to the earlier process" }).click();
  await expect(page.getByText("Move leave to these workflows")).toBeVisible({ timeout: SETTLE });
  await finishGoverned(browser, open, "open-during-switch-back");
  // Anything new uses the earlier process again, and notices are no longer offered.
  const after = await apply(employee, 3);
  await finishEarlier(browser, after);
  await employee.goto("/me/leave/absent");
  await expect(main(employee)).toContainText("Page not found");
  await employee.context().close();
  await page.context().close();
});

test("no page reported an error", () => expect(errors).toEqual([]));
