import { readFileSync, writeFileSync } from "node:fs";

import { expect, test, type Page } from "playwright/test";

/**
 * Contract years for a 3-year fixed-term contract, against STAGING ONLY
 * (anonymised, disposable data). Production's running contracts are already
 * converted, so run-e2e.sh gives the test employee a fresh 3-year contract
 * (staging only) that starts on contract years. Phases:
 *
 *   E2E_CONTRACT_YEAR_PHASE=setup     HR sets the leave year to "Contract
 *                                     year" and lets vacation roll over with
 *                                     no cap and no time limit.
 *   (run-e2e.sh runs the conversion dry run, creates the fresh contract and
 *    opens contract year 1.)
 *   E2E_CONTRACT_YEAR_PHASE=check     My Profile → Leave shows this contract
 *                                     year in plain words; the employee books
 *                                     vacation in contract year 2 before it
 *                                     starts (the form names the year and its
 *                                     allowance), and leave after the contract
 *                                     end is refused.
 *   (run-e2e.sh checks year 2 was opened on demand and audited, then runs the
 *    year-end jobs at the end of contract year 1, twice.)
 *   E2E_CONTRACT_YEAR_PHASE=withdraw  The employee withdraws the year-2 request.
 *   (run-e2e.sh runs the jobs after the contract end and checks the database.)
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const HR = process.env.E2E_HR_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_CY_EMAIL ?? "";
const VACATION_TYPE_ID = process.env.E2E_VACATION_TYPE_ID ?? "";
const PHASE = process.env.E2E_CONTRACT_YEAR_PHASE ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
/** Display dates, e.g. "11 Jan 2027". */
const YEAR_END = process.env.E2E_CY_YEAR_END ?? "";
const CONTRACT_END = process.env.E2E_CY_CONTRACT_END ?? "";
/** ISO days: a Monday in contract year 2, and one after the contract end. */
const YEAR2_DAY = process.env.E2E_CY_YEAR2_DAY ?? "";
const AFTER_END_DAY = process.env.E2E_CY_AFTER_END_DAY ?? "";
const REQUEST_FILE = "/out/contract-year-request.txt";

test.skip(
  !/:3443\b/.test(BASE) || !PASSWORD || !PHASE,
  "contract-year phases run against staging (:3443) from run-e2e.sh only",
);
test.use({ ignoreHTTPSErrors: true });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("setup: HR chooses contract years and lets vacation roll over in full", async ({ page }) => {
  test.skip(PHASE !== "setup", "setup phase only");
  test.skip(!HR || !VACATION_TYPE_ID, "Set E2E_HR_EMAIL and E2E_VACATION_TYPE_ID");
  await signIn(page, HR);

  await page.goto("/people/leave/year");
  const form = page.getByTestId("leave-year-form").filter({ visible: true }).first();
  await expect(form).toBeVisible();
  await form.getByTestId("leave-year-CONTRACT_YEAR").check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Leave year saved/)).toBeVisible();
  await page.reload();
  await expect(
    page.getByTestId("leave-year-CONTRACT_YEAR").filter({ visible: true }).first(),
  ).toBeChecked();

  await page.goto(`/people/leave/types/${VACATION_TYPE_ID}/edit`);
  const yearEnd = page.getByTestId("leave-type-year-end").filter({ visible: true }).first();
  await expect(yearEnd).toBeVisible();
  await yearEnd.getByLabel("Most days carried into the next year").fill("");
  await yearEnd.getByLabel("Carried leave must be used within (days)").fill("");
  await yearEnd.getByLabel("Unused leave carries over to the next year").check();
  await page.getByRole("button", { name: "Save" }).filter({ visible: true }).first().click();
  await page.waitForURL((url) => !url.pathname.endsWith("/edit"), { timeout: 30_000 });
});

test("check: a contract employee sees this contract year in plain words", async ({ page }) => {
  test.skip(PHASE !== "check", "check phase only");
  test.skip(!EMPLOYEE || !YEAR_END || !CONTRACT_END, "Set E2E_CY_EMAIL, E2E_CY_YEAR_END, E2E_CY_CONTRACT_END");
  await signIn(page, EMPLOYEE);

  const response = await page.goto("/me/leave");
  expect(response?.status()).toBeLessThan(400);
  const section = page.getByTestId("leave-year-end").filter({ visible: true }).first();
  await expect(section).toBeVisible();
  await expect(section.getByText("At the end of this contract year")).toBeVisible();

  const rows = section.getByTestId("leave-year-end-row");
  const vacation = rows.filter({ hasText: /Vacation/i }).first();
  const sick = rows.filter({ hasText: /Sick/i }).first();
  const personal = rows.filter({ hasText: /Personal/i }).first();

  await expect(vacation.getByTestId("leave-year-end-figures")).toContainText(/Contract year 1 .*allowed; .* used; .* left\./);
  await expect(vacation.getByTestId("leave-year-end-carry")).toContainText(
    `roll into next contract year; anything unused by ${CONTRACT_END} is lost.`,
  );
  await expect(sick.getByTestId("leave-year-end-lost")).toContainText(`left, lost on ${YEAR_END}.`);
  await expect(personal.getByTestId("leave-year-end-personal")).toContainText("left this contract year.");

  // The balances list shows this contract year, not the whole contract.
  await page.goto("/me/leave/new");
  await expect(page.getByText("No leave balances available").filter({ visible: true })).toHaveCount(0);
});

/** Walk the wizard with vacation for one day range; stops at Review. */
async function vacationToReview(page: Page, start: string, end: string) {
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  await form.getByRole("button", { name: /Vacation/ }).first().click();
  await form.getByRole("button", { name: "Continue" }).click();
  await form.getByLabel("Start date").fill(start);
  await form.getByLabel("End date").fill(end);
  await form.getByRole("button", { name: "Continue" }).click();
  await expect(form.getByText("Chargeable days")).toBeVisible();
  return form;
}

async function continueToReview(page: Page) {
  const form = page.locator("form").first();
  for (let i = 0; i < 6; i += 1) {
    if (await form.getByRole("heading", { name: /review & submit/i }).isVisible().catch(() => false)) break;
    await form.getByRole("button", { name: "Continue" }).click();
  }
  await expect(form.getByRole("heading", { name: /review & submit/i })).toBeVisible();
}

test("check: vacation in contract year 2 can be booked before that year starts", async ({ page }) => {
  test.skip(PHASE !== "check", "check phase only");
  test.skip(!EMPLOYEE || !YEAR2_DAY, "Set E2E_CY_EMAIL and E2E_CY_YEAR2_DAY");
  await signIn(page, EMPLOYEE);

  const monday = new Date(`${YEAR2_DAY}T00:00:00.000Z`);
  const tuesday = new Date(monday);
  tuesday.setUTCDate(tuesday.getUTCDate() + 1);
  const end = tuesday.toISOString().slice(0, 10);

  const form = await vacationToReview(page, YEAR2_DAY, end);
  // The form names the year the dates fall in and that year's own allowance.
  const year = form.getByTestId("leave-request-year");
  await expect(year).toContainText("These dates fall in contract year 2");
  await expect(year).toContainText(/That year allows 20 days/);
  await expect(form.getByText("Available that year")).toBeVisible();

  await continueToReview(page);
  await page.getByRole("button", { name: "Submit request" }).click();
  await page.waitForURL(/\/people\/leave\/[^/]+$/, { timeout: 30_000 });
  writeFileSync(REQUEST_FILE, new URL(page.url()).pathname);

  // My Profile → Leave: the request says which year it is in; the later year
  // shows its own allowance and what is booked.
  await page.goto("/me/leave");
  await expect(page.getByTestId("leave-request-year-label").filter({ hasText: "Contract year 2" }).first()).toBeVisible();
  const later = page.getByTestId("leave-later-years").filter({ visible: true }).first();
  await expect(later).toBeVisible();
  await expect(
    later.getByTestId("leave-later-year-row").filter({ hasText: /Vacation/ }).first(),
  ).toContainText(/Contract year 2 .*20 days allowed; .* booked; .* left\./);
});

test("check: leave after the contract end is refused", async ({ page }) => {
  test.skip(PHASE !== "check", "check phase only");
  test.skip(!EMPLOYEE || !AFTER_END_DAY, "Set E2E_CY_EMAIL and E2E_CY_AFTER_END_DAY");
  await signIn(page, EMPLOYEE);
  await vacationToReview(page, AFTER_END_DAY, AFTER_END_DAY);
  await continueToReview(page);
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.getByText(/must fall entirely within the selected contract period/).first()).toBeVisible();
  await expect(page).toHaveURL(/\/leave\/new/);
});

test("withdraw: the employee withdraws the year-2 request", async ({ page }) => {
  test.skip(PHASE !== "withdraw", "withdraw phase only");
  test.skip(!EMPLOYEE, "Set E2E_CY_EMAIL");
  const path = readFileSync(REQUEST_FILE, "utf8").trim();
  await signIn(page, EMPLOYEE);
  await page.goto(path);
  await page.getByText("Withdraw request").first().click();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByText(/Withdrawn/).first()).toBeVisible({ timeout: 30_000 });
});
