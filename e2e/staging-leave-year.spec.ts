import { expect, test, type Page } from "playwright/test";

/**
 * Leave year and permanent staff, against STAGING ONLY (anonymised,
 * disposable data). Driven by run-e2e.sh in phases:
 *
 *   E2E_LEAVE_YEAR_PHASE=setup  HR sets the leave year to the calendar year
 *                               and caps vacation carry-over at 5 days
 *                               (used within 90 days).
 *   (run-e2e.sh gives the test employee an open-ended permanent contract
 *    from 1 April 2026.)
 *   E2E_LEAVE_YEAR_PHASE=check  The employee gets a calendar-year balance
 *                               (1 Apr – 31 Dec 2026, pro-rated 9/12) and
 *                               My Profile → Leave shows what will carry
 *                               over and what will be lost.
 *   (run-e2e.sh then runs the leave-year jobs as of 1 January 2027 and
 *    checks the database: 5 days carried into 2027, the rest expired.)
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const HR = process.env.E2E_HR_EMAIL ?? "";
const LEAVE_YEAR_EMPLOYEE = process.env.E2E_LEAVE_YEAR_EMAIL ?? "";
const VACATION_TYPE_ID = process.env.E2E_VACATION_TYPE_ID ?? "";
const PHASE = process.env.E2E_LEAVE_YEAR_PHASE ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(
  !/:3443\b/.test(BASE) || !PASSWORD || !PHASE,
  "leave-year phases run against staging (:3443) from run-e2e.sh only",
);
test.use({ ignoreHTTPSErrors: true });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("setup: HR chooses a calendar leave year and caps vacation carry-over", async ({ page }) => {
  test.skip(PHASE !== "setup", "setup phase only");
  test.skip(!HR || !VACATION_TYPE_ID, "Set E2E_HR_EMAIL and E2E_VACATION_TYPE_ID");
  await signIn(page, HR);

  await page.goto("/people/leave/year");
  const form = page.getByTestId("leave-year-form").filter({ visible: true }).first();
  await expect(form).toBeVisible();
  await form.getByTestId("leave-year-CALENDAR_YEAR").check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Leave year saved/)).toBeVisible();
  await page.reload();
  await expect(
    page.getByTestId("leave-year-CALENDAR_YEAR").filter({ visible: true }).first(),
  ).toBeChecked();

  await page.goto(`/people/leave/types/${VACATION_TYPE_ID}/edit`);
  const yearEnd = page.getByTestId("leave-type-year-end").filter({ visible: true }).first();
  await expect(yearEnd.getByText("Leave above this is lost at year end.", { exact: false })).toBeVisible();
  await yearEnd.getByLabel("Most days carried into the next year").fill("5");
  await yearEnd.getByLabel("Carried leave must be used within (days)").fill("90");
  await yearEnd.getByLabel("Unused leave carries over to the next year").check();
  await page.getByRole("button", { name: "Save" }).filter({ visible: true }).first().click();
  await page.waitForURL((url) => !url.pathname.endsWith("/edit"), { timeout: 30_000 });

  await page.goto("/people/leave/types");
  await expect(
    page.getByText("Up to 5 days, use within 90 days").filter({ visible: true }).first(),
  ).toBeVisible();
});

test("check: a permanent employee gets a calendar-year balance and sees the year-end loss", async ({ page }) => {
  test.skip(PHASE !== "check", "check phase only");
  test.skip(!LEAVE_YEAR_EMPLOYEE, "Set E2E_LEAVE_YEAR_EMAIL");
  await signIn(page, LEAVE_YEAR_EMPLOYEE);

  // Opening the request page generates the balances for the new contract.
  const response = await page.goto("/me/leave/new");
  expect(response?.status()).toBeLessThan(400);
  await expect(
    page.getByText("No leave balances available").filter({ visible: true }),
  ).toHaveCount(0);

  await page.goto("/me/leave");
  const yearEnd = page.getByTestId("leave-year-end").filter({ visible: true }).first();
  await expect(yearEnd).toBeVisible();
  const vacation = yearEnd.getByTestId("leave-year-end-row").filter({ hasText: /Vacation/i });
  // 15 days a year, joined 1 April: 9/12 = 11.25 days for 2026.
  await expect(vacation).toContainText("11.25 days left");
  await expect(vacation).toContainText(/31 Dec 2026/);
  await expect(vacation.getByTestId("leave-year-end-lost")).toContainText("6.25 days will be lost");
  await expect(vacation).toContainText("5 days will carry into next year");
  await expect(vacation).toContainText(/must be used by 31 Mar 2027/);
});
