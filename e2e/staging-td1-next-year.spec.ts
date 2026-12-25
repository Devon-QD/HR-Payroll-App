import { expect, test, type Page } from "playwright/test";

/**
 * Next year's TD1 (owner request, 12 Dec 2026), on STAGING: payroll records
 * a TD1 for next year before 1 January, and this year's profile is untouched.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_ID ?? "";
const SETTLE = 30_000;
const THIS_YEAR = new Date().getUTCFullYear();
const NEXT_YEAR = THIS_YEAR + 1;

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD || !EMPLOYEE,
  "staging only",
);
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

const taxForm = (page: Page) => page.locator("#tax form");

/** Every named field in the tax form, as it would be submitted. */
async function fields(page: Page) {
  return taxForm(page).evaluate((form) =>
    [...new FormData(form as HTMLFormElement).entries()].map(([k, v]) => `${k}=${v}`),
  );
}

async function expectYear(page: Page, year: number) {
  await expect(taxForm(page).locator('input[name="taxYear"]')).toHaveValue(String(year), {
    timeout: SETTLE,
  });
}

test("says no personal allowance is given while there is no TD1", async ({ page }) => {
  await signIn(page);
  await page.goto(`/payroll/employees/${EMPLOYEE}/tax-year?year=${NEXT_YEAR}`);
  await expect(page.getByText("None (no TD1)")).toBeVisible({ timeout: SETTLE });
  await page.goto("/payroll");
  await expect(
    page.getByText(/PAYE is higher because no personal allowance is given/).first(),
  ).toBeVisible({ timeout: SETTLE });
  await page.screenshot({ path: "/out/td1-wording.png" });
});

test("records next year's TD1 and leaves this year alone", async ({ page }) => {
  await signIn(page);
  await page.goto(`/payroll/employees/${EMPLOYEE}`);
  await expectYear(page, THIS_YEAR);
  const before = await fields(page);

  const years = page.getByRole("navigation", { name: "Tax profile year" });
  await years.getByRole("link", { name: String(NEXT_YEAR) }).click();
  await expectYear(page, NEXT_YEAR);
  await expect(page.getByText(`Saving here does not change ${THIS_YEAR}.`)).toBeVisible();
  await page.screenshot({ path: "/out/td1-next-year-form.png" });

  // Submitted with no method: the form says why it was refused.
  const form = taxForm(page);
  await form.locator("#td1TaxMode").selectOption("STATUTORY_DEFAULT");
  await form.locator("#td1DeclarationStatus").selectOption("SUBMITTED");
  await form.locator("#td1ChangeReason").fill("E2E declaration received");
  await form.getByRole("button", { name: "Save tax profile" }).click();
  await expect(form.getByText(/but the method is No TD1/)).toBeVisible({ timeout: SETTLE });

  await form.locator("#td1TaxMode").selectOption("STANDARD_TD1");
  await form.locator("#personalAllowanceEligible").selectOption("yes");
  await form.locator('input[name="td1PersonalAllowanceClaimed"]').check();
  await form.locator('input[name="td1NisClaimed"]').check();
  await form.getByRole("button", { name: "Save tax profile" }).click();
  await expect(page.getByText(`Tax profile for ${NEXT_YEAR} saved.`).first()).toBeVisible({
    timeout: SETTLE,
  });

  await page.goto(`/payroll/employees/${EMPLOYEE}?year=${NEXT_YEAR}`);
  await expectYear(page, NEXT_YEAR);
  await expect(taxForm(page).locator("#td1DeclarationStatus")).toHaveValue("SUBMITTED");
  await expect(taxForm(page).locator("#td1TaxMode")).toHaveValue("STANDARD_TD1");

  await page.goto(`/payroll/employees/${EMPLOYEE}`);
  await expectYear(page, THIS_YEAR);
  expect(await fields(page)).toEqual(before);
});

test("the year switch stays on the People record's Payroll tab", async ({ page }) => {
  await signIn(page);
  await page.goto(`/people/employees/${EMPLOYEE}/payroll`);
  await expectYear(page, THIS_YEAR);
  await page
    .getByRole("navigation", { name: "Tax profile year" })
    .getByRole("link", { name: String(NEXT_YEAR) })
    .click();
  await expectYear(page, NEXT_YEAR);
  expect(new URL(page.url()).pathname).toBe(`/people/employees/${EMPLOYEE}/payroll`);
});

// Leaves a January draft run behind, so it needs a staging copy without one.
test("next January's draft run and the readiness notice lead to next year's form", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll/runs/new");
  await page.locator("#periodKey").fill(`${NEXT_YEAR}-01`);
  await page.getByRole("button", { name: "Create draft run" }).click();
  await page.waitForURL(/\/payroll\/runs\/(?!new)[^/?]+/, { timeout: SETTLE });
  const runPath = new URL(page.url()).pathname;

  await page.goto(`${runPath}/payslips`);
  const menus = page.getByRole("button", { name: /^Actions for / });
  await expect(menus.first()).toBeVisible({ timeout: SETTLE });
  const record = page.getByRole("menuitem", { name: `Record ${NEXT_YEAR} TD1` });
  let found = false;
  for (let i = 0; i < (await menus.count()) && !found; i += 1) {
    await menus.nth(i).click();
    await expect(page.getByRole("menuitem", { name: "View payslip" })).toBeVisible();
    found = (await record.count()) > 0;
    if (!found) await page.keyboard.press("Escape");
  }
  expect(found).toBe(true);
  await page.screenshot({ path: "/out/td1-pay-run-menu.png" });
  await record.click();
  await expectYear(page, NEXT_YEAR);

  await page.goto("/payroll");
  const notice = page
    .getByTestId(`readiness-group-td1-${NEXT_YEAR}`)
    .getByRole("link", { name: /^Record TD1: / })
    .first();
  await expect(notice).toBeVisible({ timeout: SETTLE });
  await notice.click();
  await expectYear(page, NEXT_YEAR);
});
