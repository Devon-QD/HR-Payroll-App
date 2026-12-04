import { expect, test, type Page } from "playwright/test";

/**
 * Contract years for a 3-year fixed-term contract, against STAGING ONLY
 * (anonymised, disposable data). Driven by run-e2e.sh in phases:
 *
 *   E2E_CONTRACT_YEAR_PHASE=setup  HR sets the leave year to "Contract year"
 *                                  and lets vacation roll over with no cap
 *                                  and no time limit.
 *   (run-e2e.sh runs the conversion dry run, then applies it to the test
 *    employee's 3-year contract with a staging approval reference.)
 *   E2E_CONTRACT_YEAR_PHASE=check  My Profile → Leave shows this contract
 *                                  year's allowance, used and left, and in
 *                                  plain words what happens at its end.
 *   (run-e2e.sh then runs the year-end jobs at the end of contract year 1 and
 *    at the end of the contract and checks the database.)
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
