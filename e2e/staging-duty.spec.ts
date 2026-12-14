import { expect, test, type Page } from "playwright/test";

/**
 * Assumption of duty on STAGING: HR says somebody on leave is back early,
 * records their paper form, which ends the leave, then starts it again and
 * cancels it, which puts the leave back. Also the rules and the print view.
 * Needs the leave run-e2e.sh seeds for Who's Out.
 */
const HR = process.env.E2E_HR_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_ID = process.env.E2E_EMPLOYEE_ID ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;
const LEAVE = "/people/leave/e2e-whos-out-live";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !HR || !EMPLOYEE || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

const shot = (page: Page, name: string) => (SHOTS ? page.screenshot({ path: `${SHOTS}/duty-${name}.png`, fullPage: true }) : Promise.resolve());

let form = "";

test("HR sets when a form is needed", async ({ page }) => {
  await signIn(page, HR);
  await page.goto("/people/leave/duty");
  const rules = page.getByTestId("duty-rules");
  await expect(rules.locator('input[name="on"]')).toBeChecked();
  await rules.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Anyone due at work before .* is not asked/)).toBeVisible({ timeout: SETTLE });
  await shot(page, "rules");
});

test("back early on a paper form, which ends the leave, then started again and cancelled", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, HR);
  await page.goto(LEAVE);
  await page.getByTestId("duty-early-return").click();
  await page.waitForURL(/\/me\/duty\/[^/]+$/, { timeout: SETTLE });
  form = new URL(page.url()).pathname;

  const paper = page.getByTestId("duty-paper");
  await paper.locator('input[name="agree"]').check();
  await paper.getByRole("button", { name: "Record paper form" }).click();
  await expect(page.getByTestId("duty-ended-early")).toBeVisible({ timeout: SETTLE });
  await shot(page, "ended-early");

  await page.goto(`${form}/print`);
  await expect(page.getByTestId("duty-print")).toContainText("Signed on paper");
  await shot(page, "print");
  await page.goto(LEAVE);
  await expect(page.getByTestId("duty-card")).toContainText("at work from");

  await page.goto(form);
  for (const [open, done, next] of [["Start again", "Start again", "Not needed"], ["Not needed", "Cancel this form", "Start again"]] as const) {
    await page.getByRole("button", { name: open }).click();
    await page.locator('textarea[name="reason"]').fill("Staging check");
    await page.getByRole("button", { name: done }).click();
    await expect(page.getByRole("button", { name: next })).toBeVisible({ timeout: SETTLE });
  }
  await expect(page.getByText(/Cancelled by/)).toBeVisible();
});

test("the pop-up keeps asking until the employee signs, and HR can delete the form", async ({ browser }) => {
  test.skip(!EMPLOYEE_ID, "needs the employee's record");
  test.setTimeout(180_000);
  const open = async (email: string) => {
    const page = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } })).newPage();
    await signIn(page, email);
    return page;
  };
  const hr = await open(HR);
  await hr.goto(`/people/employees/${EMPLOYEE_ID}/contracts`);
  const hrefs = await hr.locator(`a[href*="/people/employees/${EMPLOYEE_ID}/contracts/"]`).evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
  let started = "";
  for (const href of new Set(hrefs.filter((h) => /\/contracts\/(?!new)[^/?#]+$/.test(h)))) {
    await hr.goto(href);
    if ((await hr.getByTestId("duty-start").count()) === 0) continue;
    await hr.getByTestId("duty-start").click();
    await hr.waitForURL(/\/me\/duty\/[^/]+$/, { timeout: SETTLE });
    started = new URL(hr.url()).pathname;
    break;
  }
  expect(started, "a contract HR can start a form for").not.toBe("");

  try {
    const employee = await open(EMPLOYEE);
    const gate = employee.getByTestId("duty-gate");
    await expect(gate).toContainText("Assumption of duty", { timeout: SETTLE });
    await employee.keyboard.press("Escape");
    await employee.mouse.click(5, 5);
    await expect(gate).toBeVisible();
    await employee.goto("/me");
    await expect(gate).toBeVisible({ timeout: SETTLE });
    await shot(employee, "gate");
    await gate.locator('input[name="agree"]').check();
    await gate.getByRole("button", { name: "Sign", exact: true }).click();
    await expect(gate).toHaveCount(0, { timeout: SETTLE });
    await employee.reload();
    await expect(employee.getByRole("main").first()).toBeVisible({ timeout: SETTLE });
    await expect(gate).toHaveCount(0);
  } finally {
    // Also when something above failed, so the employee is not kept out of the tests that follow.
    await hr.goto(started);
    await hr.getByRole("button", { name: "Delete", exact: true }).click();
    await hr.locator('textarea[name="reason"]').fill("Staging check");
    await hr.getByRole("button", { name: "Delete this form" }).click();
    await hr.waitForURL(/\/people\/leave\/duty/, { timeout: SETTLE });
  }
});

test("somebody else cannot open the form or the settings page", async ({ page }) => {
  expect(form).not.toBe("");
  await signIn(page, EMPLOYEE);
  for (const path of [form, "/people/leave/duty"]) {
    await page.goto(path);
    await expect(page.getByText("Page not found")).toBeVisible({ timeout: SETTLE });
  }
});
