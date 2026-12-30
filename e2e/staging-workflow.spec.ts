import { expect, test, type Browser, type Page } from "playwright/test";
import { LEAVE_GOVERNED } from "./leave-mode";

/**
 * Leave workflow write path against STAGING ONLY (anonymised, disposable
 * data; the next refresh-staging.sh wipes it). run-e2e.sh passes the
 * employee, their reporting-line approver and an HR user (leave.manage).
 *
 *   employee submits → approver returns for correction → employee corrects
 *   and resubmits → approver approves → HR confirms → Approved
 *
 * Also checks the wizard no longer submits before "Send request", and
 * saves screenshots of the route timeline and approvals queue.
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const APPROVER = process.env.E2E_APPROVER_EMAIL ?? "";
const HR = process.env.E2E_HR_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const ALLOW_LOCAL = process.env.E2E_ALLOW_LOCAL === "1";
/**
 * Server actions answer in ~100 ms, but the page only re-renders about 20 s
 * later (seen with the existing Approve action too — a pre-existing lag,
 * tracked separately). Wait long enough for that.
 */
const ACTION_SETTLE_MS = 45_000;

test.skip(
  (!/:3443\b/.test(BASE) && !ALLOW_LOCAL) || !EMPLOYEE || !APPROVER || !PASSWORD,
  "workflow write tests run against staging (:3443) with employee + approver logins",
);
test.use({ ignoreHTTPSErrors: true });
test.describe.configure({ mode: "serial", timeout: 120_000 });

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  return page;
}

/**
 * A weekday from 200 days ahead that changes every 10 s (never clashes with
 * staging-write). Relative to today so it stays inside the employee's
 * contract; a later leave/contract year is opened when leave is booked in it.
 */
function uniqueWeekday(): string {
  let n = Math.floor(Date.now() / 10_000) % 100;
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 200));
  while (true) {
    // Fixed public holidays don't count as leave days, so the wizard stops on them.
    const holiday = ["08-01", "08-31", "09-24", "12-25", "12-26"].includes(d.toISOString().slice(5, 10));
    if (!holiday && d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && n-- === 0) break;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return d.toISOString().slice(0, 10);
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

/** Walk the wizard from the current step to Review, asserting nothing submits early. */
async function continueToReview(page: Page) {
  const form = page.locator("form").first();
  for (let i = 0; i < 6; i += 1) {
    if (await form.getByRole("heading", { name: /check your request/i }).isVisible().catch(() => false)) break;
    await form.getByRole("button", { name: "Continue" }).click();
    // Double-submit regression: still on the wizard after every Continue.
    await expect(page).toHaveURL(/\/leave\/new/);
  }
  await expect(form.getByRole("heading", { name: /check your request/i })).toBeVisible();
  await page.waitForTimeout(1_000);
  await expect(page).toHaveURL(/\/leave\/new/);
}

/** The route on a leave request: Workflow Studio stages, or the earlier engine's steps. */
function route(page: Page) {
  return LEAVE_GOVERNED ? page.getByTestId("governed-stages").last() : page.getByTestId("workflow-route").last();
}
function routeSteps(page: Page) {
  return LEAVE_GOVERNED ? route(page).locator(":scope > li").filter({ has: page.getByText(/^(Done|With them now|On hold|Passed over|Not reached)$/) }) : route(page).getByTestId("workflow-step");
}

/** Sign the stage waiting on this person (Workflow Studio). */
async function signGoverned(page: Page, name: RegExp) {
  const button = page.getByTestId("governed-decision").getByRole("button", { name });
  await button.click();
  await expect(page.getByTestId("governed-decision")).toHaveCount(0, { timeout: ACTION_SETTLE_MS });
}

let firstRequestUrl = "";
let correctedRequestUrl = "";

test("employee submits; nothing is created before Send request", async ({ browser }) => {
  const day = uniqueWeekday();
  const page = await signedIn(browser, EMPLOYEE);
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  await form.getByRole("button", { name: /Personal Leave/ }).click();
  await form.getByLabel("First day").fill(day);
  await form.getByLabel("Last day").fill(day);
  await continueToReview(page);

  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL(/\/people\/leave\/[^/]+$/, { timeout: 30_000 });
  firstRequestUrl = new URL(page.url()).pathname;
  await expect(route(page)).toBeVisible();
  await expect(routeSteps(page).first()).toContainText(/With them now/);
  await page.context().close();
});

test("approver sees it in the queue and returns it for correction", async ({ browser }) => {
  const page = await signedIn(browser, APPROVER);
  await page.goto("/people/leave/approvals");
  await expect(page.getByRole("heading", { name: "Leave approvals" })).toBeVisible();
  // Rows link through a full-row overlay anchor (no text of its own).
  await expect(page.locator(`a[href^="${firstRequestUrl}"]`).first()).toBeAttached();
  await shot(page, "approvals-queue-approver");

  await page.goto(firstRequestUrl);
  if (LEAVE_GOVERNED) {
    const decision = page.getByTestId("governed-decision");
    await decision.getByLabel("Comment").fill("E2E: please add a comment for your approver.");
    await decision.getByRole("button", { name: "Return for correction" }).click();
    await expect(decision).toHaveCount(0, { timeout: ACTION_SETTLE_MS });
    await expect(page.locator("main")).toContainText(/Returned/, { timeout: ACTION_SETTLE_MS });
  } else {
    await page.getByRole("button", { name: "Return for correction" }).click();
    await page.getByLabel("What needs correcting").fill("E2E: please add a comment for your approver.");
    await page.getByRole("button", { name: "Return to employee" }).click();
    await expect(page.locator("main")).toContainText(/Returned for correction/, { timeout: ACTION_SETTLE_MS });
    await expect(page.getByTestId("workflow-history").last()).toContainText(/Returned for correction/);
  }
  await page.context().close();
});

test("employee corrects and resubmits as a linked request", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  await page.goto(firstRequestUrl);
  await page.getByRole("button", { name: "Correct and resubmit" }).or(page.getByRole("link", { name: "Correct and resubmit" })).first().click();
  await expect(page.getByRole("note")).toContainText(/Correcting/);
  const form = page.locator("form").first();
  await continueToReview(page);
  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL((url) => /\/people\/leave\/[^/]+$/.test(url.pathname) && url.pathname !== firstRequestUrl, {
    timeout: 30_000,
  });
  correctedRequestUrl = new URL(page.url()).pathname;
  // Both engines link the corrected request to the returned one.
  await expect(page.locator("main")).toContainText(/Corrected version of/);
  if (LEAVE_GOVERNED) await expect(page.locator("main")).toContainText(/Resubmitted after correction/);
  void form;
  await page.context().close();
});

test("approver approves the corrected request", async ({ browser }) => {
  const page = await signedIn(browser, APPROVER);
  await page.goto(correctedRequestUrl);
  if (LEAVE_GOVERNED) {
    await signGoverned(page, /^(approve|recommend)/i);
    await expect(routeSteps(page).first()).toContainText(/Done/, { timeout: ACTION_SETTLE_MS });
  } else {
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByTestId("workflow-history").last()).toContainText(/Approved/, { timeout: ACTION_SETTLE_MS });
  }
  await shot(page, "leave-timeline-after-manager");
  await page.context().close();
});

test("HR confirms; the request is approved and the timeline shows every step", async ({ browser }) => {
  test.skip(!HR, "Set E2E_HR_EMAIL (a user holding leave.manage)");
  const page = await signedIn(browser, HR);
  await page.goto("/people/leave/approvals?view=all");
  await shot(page, "approvals-queue-hr-all");
  await page.goto(correctedRequestUrl);
  if (LEAVE_GOVERNED) {
    await signGoverned(page, /^(approve|confirm|verify|acknowledge|process|complete)/i);
    await expect(page.locator("main")).toContainText(/Approved/, { timeout: ACTION_SETTLE_MS });
    // Every stage of the workflow is signed.
    const steps = routeSteps(page);
    expect(await steps.count()).toBeGreaterThanOrEqual(2);
    await expect(steps.filter({ hasNotText: /Done|Passed over/ })).toHaveCount(0);
  } else {
    await page.getByRole("button", { name: /^(Approve|Confirm \(HR\))$/ }).click();
    await expect(routeSteps(page).nth(1)).toContainText(/Approved/, { timeout: ACTION_SETTLE_MS });
    const steps = routeSteps(page);
    await expect(steps).toHaveCount(2);
    await expect(steps.nth(1)).toContainText(/Approved/);
  }
  await shot(page, "leave-timeline-approved");
  await page.goto(firstRequestUrl);
  await expect(page.locator("main")).toContainText(/Resubmitted as/);
  await shot(page, "leave-timeline-returned");
  if (LEAVE_GOVERNED) {
    // Approvals is the one page for this now.
    await page.goto("/people/leave/workflow/routing");
    await expect(page).toHaveURL(/\/settings\/approvals$/);
  } else {
    await page.goto("/people/leave/workflow/routing");
    await expect(page.getByRole("heading", { name: "Workflow engine" }).last()).toBeVisible();
  }
  await shot(page, "routing-settings");
  await page.context().close();
});
