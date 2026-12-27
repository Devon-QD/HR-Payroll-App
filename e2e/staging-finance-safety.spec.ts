import { expect, test, type Page } from "playwright/test";

/**
 * Finance safety (v0.129.0) on STAGING: a pay run names who did each step, and
 * saving a PAYE rate that reaches an open pay run lists that run and asks
 * first. What is made here (a draft run, pay rules from 2099) is deleted again.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

/** Opens a new draft run for the first month from next month without one. */
async function openDraftRun(page: Page): Promise<{ path: string; monthKey: string }> {
  const now = new Date();
  for (let ahead = 1; ahead <= 12; ahead += 1) {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + ahead, 1));
    const monthKey = month.toISOString().slice(0, 7);
    await page.goto("/payroll/runs/new");
    await page.locator("#periodKey").fill(monthKey);
    await page.locator('input[name="payeeGroup"][value="EMPLOYEE"]').check({ force: true });
    await page.getByRole("button", { name: "Create draft run" }).first().click();
    const opened = await Promise.race([
      page.waitForURL((url) => /^\/payroll\/runs\/(?!new$)[^/]+/.test(url.pathname), { timeout: 60_000 }).then(() => true),
      page.getByText(/regular run already exists for/).first().waitFor({ timeout: 60_000 }).then(() => false),
    ]);
    if (opened) return { path: new URL(page.url()).pathname, monthKey };
  }
  throw new Error("no month without a pay run");
}

async function cancelRun(page: Page, path: string) {
  await page.goto(path);
  await page.getByRole("button", { name: "More pay run actions" }).first().click();
  await page.getByRole("menuitem", { name: "Delete draft" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("the next one takes its number");
  await dialog.getByRole("button", { name: "Delete pay run" }).click();
  await page.waitForURL((url) => url.pathname === "/payroll/runs", { timeout: SETTLE });
}

test("pay runs name each step, and a rate save lists the open runs it recalculates", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page);
  const run = await openDraftRun(page);

  try {
    const people = page.getByTestId("who-did-what").first();
    await expect(people).toContainText("Created by", { timeout: SETTLE });
    // Who can approve is named; nobody has yet.
    await expect(people).toContainText(/Approve \(later\)|Not approved yet/);
    await expect(people).toContainText("Not posted yet");
    // Pay engine: the person who prepared the run sees why they can't
    // approve it, instead of an Approve button that would fail.
    await expect(page.getByText(/You prepared this run, so .+ can approve it/)).toBeVisible();
    // Pay engine step 4: the run has one problem list (or says there is none).
    await expect(page.getByTestId("pay-run-problems")).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/finance-safety-run.png`, fullPage: true });

    // A PAYE version from the start of that month reaches the draft run.
    const year = run.monthKey.slice(0, 4);
    await page.goto("/payroll/settings/paye/new");
    await page.locator("#effectiveFrom").fill(`${run.monthKey}-01`);
    await page.locator("#versionLabel").fill(`e2e ${year}`);
    await page.locator("#taxYear").fill(year);
    await page.locator("#sourceReference").fill("e2e: not saved");
    await page.getByRole("button", { name: "Save PAYE config" }).first().click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(/Recalculate \d+ open pay runs?\?/, { timeout: SETTLE });
    await expect(dialog).toContainText("draft.");
    await expect(dialog).toContainText("Posted pay runs are never changed.");
    await expect(dialog.getByRole("button", { name: /^Save and (recalculate|clear approvals)$/ })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/finance-safety-rate-confirm.png` });

    // Cancel saves nothing and keeps what was typed.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe("/payroll/settings/paye/new");
    await expect(page.locator("#sourceReference")).toHaveValue("e2e: not saved");
  } finally {
    await cancelRun(page, run.path);
  }
});

test("the next pay run takes the number of a cancelled one", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page);
  const numbers: string[] = [];
  for (let round = 0; round < 2; round += 1) {
    const run = await openDraftRun(page);
    const number = page.locator("main").getByText(/\bPAY-\d{6}\b/).filter({ visible: true }).first();
    await expect(number).toBeVisible({ timeout: SETTLE });
    numbers.push((await number.innerText()).match(/PAY-\d{6}/)![0]);
    await cancelRun(page, run.path);
    await expect(page.getByText(`Pay run ${numbers[round]} deleted.`).first()).toBeVisible({ timeout: SETTLE });
  }
  expect(numbers[1]).toBe(numbers[0]);
});

test("the minimum wage is kept by date under Statutory rates", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll/settings/minimum-wage");
  const rates = page.getByTestId("minimum-wage-rates");
  await expect(rates).toContainText("20.50 an hour", { timeout: SETTLE });
  await expect(rates).toContainText("In force");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/minimum-wage.png`, fullPage: true });
});


test("a contract says how its rate is paid: month, day or hour", async ({ page }) => {
  const employeeId = process.env.E2E_EMPLOYEE_ID ?? "";
  test.skip(!employeeId, "no employee on this staging copy");
  await signIn(page);
  await page.goto(`/people/employees/${employeeId}/contracts`);
  const link = page.locator(`a[href^="/people/employees/${employeeId}/contracts/c"]`).first();
  await link.waitFor({ state: "attached", timeout: SETTLE });
  const href = (await link.getAttribute("href"))!.split(/[?#]/)[0]!.split("/").slice(0, 6).join("/");
  await page.goto(`${href}/edit`);
  const basis = page.getByTestId("contract-pay-basis");
  await expect(async () => {
    await page.getByRole("button", { name: "Pay and terms" }).click();
    await expect(basis).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: SETTLE });
  await expect(basis.locator("option")).toHaveText(["By the month (salary)", "By the day", "By the hour"]);
  // The form answers once the page has finished loading: pick again until it does.
  await expect(async () => {
    await basis.selectOption("HOURLY");
    await expect(page.getByText("Rate per hour", { exact: true })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: SETTLE });
  await expect(page.getByLabel("Hours in a normal day")).toBeVisible();
  // The monthly figure is not carried into the hourly rate.
  await expect(page.locator("#baseSalary")).toHaveValue("");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/contract-pay-basis.png`, fullPage: true });
  // Nothing is saved: the form is left without submitting.
});

test("overtime rules: read, try, add a version with a set amount, then delete it", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll/settings/overtime");
  const versions = page.getByTestId("overtime-versions");
  await expect(versions).toContainText("Over 8 hours on a working day", { timeout: SETTLE });
  await expect(versions).toContainText("the first 4 hours at 1.5× the hourly rate");

  // Try it: 12 hours on the Monday of a week in force.
  const tryIt = page.getByTestId("overtime-try");
  // The page may still be hydrating: fill until the week shown changes.
  await expect(async () => {
    // Clear first: the same value again fires no change.
    await tryIt.getByLabel("Week of").fill("");
    await tryIt.getByLabel("Week of").fill("2026-12-07");
    await expect(tryIt.getByLabel(/^Mon 7$/)).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: SETTLE });
  await tryIt.getByLabel(/^Mon 7$/).fill("12");
  await expect(page.getByTestId("overtime-try-result")).toContainText("4 overtime");
  await expect(page.getByTestId("overtime-try-result")).toContainText("123.00");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/overtime-settings.png`, fullPage: true });

  // A new version far in the future, so nothing in force changes.
  await page.getByRole("button", { name: "New rules from a date" }).click();
  const editor = page.getByTestId("overtime-editor");
  await editor.getByLabel("From").fill("2099-01-01");
  await editor.getByLabel("Source (optional)").fill("E2E agreement");
  const firstRule = editor.getByTestId("overtime-rule-editor").first();
  await firstRule.getByLabel("Band 1 pay type").selectOption("AMOUNT");
  await firstRule.getByLabel("Band 1 amount").fill("45");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/overtime-editor.png`, fullPage: true });
  await editor.getByTestId("overtime-save").click();
  const added = page.getByTestId("overtime-version").filter({ hasText: "E2E agreement" });
  await expect(added).toContainText("Upcoming", { timeout: SETTLE });
  await expect(added).toContainText("the first 4 hours at TTD 45.00 an hour");

  // Edit and Delete are in the version's ⋯ menu (v0.215.0).
  await added.getByRole("button", { name: /More for the rules from/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByTestId("overtime-version").filter({ hasText: "E2E agreement" })).toHaveCount(0, { timeout: SETTLE });
});

test("hours: the month list and a person's month open, and the menu links to them", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll/runs");
  const menuLink = page.locator('a[href="/payroll/hours"]').filter({ visible: true }).first();
  await menuLink.waitFor({ state: "attached", timeout: SETTLE });
  await page.goto("/payroll/hours?month=2026-12");
  const month = page.getByTestId("hours-month");
  await expect(month).toContainText("Hours for December 2026", { timeout: SETTLE });
  await expect(month).toContainText("approved hours only");
  await page.getByRole("link", { name: "Month after" }).click();
  await expect(month).toContainText("Hours for January 2027", { timeout: SETTLE });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/hours-month.png`, fullPage: true });

  const employeeId = process.env.E2E_EMPLOYEE_ID ?? "";
  test.skip(!employeeId, "no employee on this staging copy");
  await page.goto(`/payroll/hours/${employeeId}?month=2026-12`);
  const sheet = page.getByTestId("time-sheet");
  await expect(sheet).toContainText("December 2026", { timeout: SETTLE });
  await expect(page.getByTestId("time-sheet-status")).toBeVisible();
  // 25 December is on the shared holiday list on staging.
  await expect(sheet).toContainText("Public holiday");
  await expect(page.getByTestId("time-sheet-pay")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/hours-person.png`, fullPage: true });
});

test("hours: the month's spreadsheet downloads", async ({ page }) => {
  await signIn(page);
  const response = await page.request.get("/payroll/hours/template?month=2027-01");
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("spreadsheetml");
  expect(response.headers()["content-disposition"]).toContain('filename="hours-2027-01.xlsx"');
  expect((await response.body()).subarray(0, 2).toString()).toBe("PK");
});

test("overtime rules say whether unworked public holidays are paid", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll/settings/overtime");
  await expect(page.getByTestId("overtime-holiday-pay").first()).toContainText("paid as a normal day", { timeout: SETTLE });
});

test("pay rules: the page lists the rules in force and Try it works out an hourly rate", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll/settings/pay-rules");
  await expect(page.getByTestId("pay-rules-salaried-hourly").first()).toContainText("× 12 ÷ 52", { timeout: SETTLE });
  await expect(page.getByTestId("pay-rules-leave-pay").first()).toContainText("normal day");
  await expect(page.getByTestId("pay-rules-part-month").first()).toContainText("By calendar days");
  await expect(page.getByTestId("pay-rules-unpaid-leave").first()).toContainText("Allowances are not reduced");
  await expect(page.getByTestId("pay-rules-paye-refund").first()).toContainText("Don't refund in payroll");
  await expect(page.getByTestId("pay-rules-travel-limit").first()).toContainText("1,500");
  await expect(page.getByTestId("pay-rules-deduction-limit").first()).toContainText(/No limit|at most|at least/);
  await expect(page.getByTestId("pay-rules-severance").first()).toContainText("On retrenchment");
  await expect(page.getByTestId("pay-rules-back-pay").first()).toContainText("Taxed");
  await expect(page.getByTestId("pay-rules-unpaid-leave-tax").first()).toContainText("Before tax");
  await expect(page.getByTestId("pay-rules-mid-year-paye").first()).toContainText("Count only the months");
  await expect(page.getByTestId("pay-rules-bonus-tax").first()).toContainText("Like the rest of the month's pay");
  await expect(page.getByTestId("pay-rules-nis-weeks").first()).toContainText("Mondays employed");
  await expect(page.getByTestId("pay-rules-nis-class").first()).toContainText("The period's pay");
  await page.locator("#try-salary").fill("5200");
  await page.locator("#try-hours").fill("40");
  await expect(page.getByTestId("pay-rules-try-result")).toContainText("30.00 an hour");
  await page.goto("/payroll/settings/overtime");
  await expect(page.getByTestId("overtime-daily-counts-week").first()).toContainText("don't count towards the weekly limit", { timeout: SETTLE });
  await expect(page.getByTestId("overtime-week-and-unit").first()).toContainText("The week runs Monday to Sunday");
});

test("pay rules: counting a bonus once can be saved from a date, and deleted again", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll/settings/pay-rules");
  const far = page.getByTestId("pay-rules-version").filter({ hasText: "2099" });
  await expect(page.getByTestId("pay-rules-bonus-tax").first()).toBeVisible({ timeout: SETTLE });
  await expect(async () => {
    await page.getByRole("button", { name: "New rules from a date" }).click({ timeout: 2_000 });
    await expect(page.getByTestId("pay-rules-editor")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: SETTLE });
  // It starts on the way bonuses are taxed today.
  const choice = page.getByTestId("pay-rules-bonusTax-choice");
  await expect(choice.getByLabel(/Like the rest of the month/)).toBeChecked();
  await page.locator("#pr-from").fill("2099-01-01");
  await choice.getByLabel(/Count the bonus once/).check();
  await page.getByRole("button", { name: "Save rules" }).click();
  await expect(far.getByTestId("pay-rules-bonus-tax")).toContainText("Count the bonus once", { timeout: SETTLE });
  // The rules in force today are untouched.
  await expect(page.getByTestId("pay-rules-version").filter({ hasText: "In force" }).getByTestId("pay-rules-bonus-tax")).toContainText("Like the rest of the month");
  await far.getByRole("button", { name: /^More for the rules from/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: /^Delete/ }).click();
  await expect(far).toHaveCount(0, { timeout: SETTLE });
});

test("deductions by group: the Settings page lists each group, Board members not taking NIS by default", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll/settings/deductions-by-group");
  const table = page.getByTestId("deductions-by-group");
  await expect(table).toContainText("Board members", { timeout: SETTLE });
  await expect(table).toContainText("Takes NIS");
  await expect(page.getByTestId("group-BOARD-exemptFromPaye")).toBeChecked();
});

test("leave types say how each pays while on leave", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/leave/types");
  await expect(page.getByRole("columnheader", { name: "Pay while on leave" })).toBeVisible({ timeout: SETTLE });
});

test("gratuity and leave rules: the gratuity policy, a leave type and Leave year show their choices", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll/settings/gratuity/new");
  await expect(page.getByTestId("gratuity-early-exit-months")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("gratuity-years-rounding").getByLabel(/Rounded to 2 decimals/)).toBeChecked();
  await expect(page.getByTestId("gratuity-unpaid-leave-reduces")).not.toBeChecked();

  await page.goto("/people/leave/types/new");
  await expect(page.getByTestId("leave-weekend-between").getByLabel(/only if this is sick leave/)).toBeChecked({ timeout: SETTLE });

  await page.goto("/people/leave/year");
  await expect(page.getByTestId("leave-counting-form")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("leave-part-months-WHOLE_MONTH")).toBeChecked();
  await expect(page.getByTestId("leave-service-months-COMPLETED")).toBeChecked();
});

test("dates and housekeeping: Pay rules show filing days, long day and gratuity reminders; Security keeps posted payroll", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll/settings/pay-rules");
  await expect(page.getByTestId("pay-rules-filing-due").first()).toContainText("day 15 of the next month", { timeout: SETTLE });
  await expect(page.getByTestId("pay-rules-long-day").first()).toContainText("16 hours");
  await expect(page.getByTestId("pay-rules-gratuity-reminders").first()).toContainText("30, 60, 90 days");
  await page.goto("/settings/security");
  await expect(page.getByTestId("payroll-retention-form")).toBeVisible({ timeout: SETTLE });
});
