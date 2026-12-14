import { expect, test, type Page } from "playwright/test";

/**
 * Assumption of duty on STAGING: HR says somebody on leave is back early,
 * records their paper form, settles the early day, then starts it again and
 * cancels it, which leaves the leave as it was. Also the rules and the print view.
 * Needs the leave run-e2e.sh seeds for Who's Out.
 */
const HR = process.env.E2E_HR_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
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

test("back early on a paper form, settled, then started again and cancelled", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, HR);
  await page.goto(LEAVE);
  await page.getByTestId("duty-early-return").click();
  await page.waitForURL(/\/me\/duty\/[^/]+$/, { timeout: SETTLE });
  form = new URL(page.url()).pathname;

  const paper = page.getByTestId("duty-paper");
  await paper.locator('input[name="agree"]').check();
  await paper.getByRole("button", { name: "Record paper form" }).click();
  const settle = page.getByTestId("duty-settle");
  await expect(settle).toBeVisible({ timeout: SETTLE });
  await shot(page, "settle");
  await settle.locator("textarea").fill("Leave dates corrected");
  await settle.getByRole("button", { name: "Settle" }).click();
  await expect(page.getByText(/Settled by/)).toBeVisible({ timeout: SETTLE });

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

test("somebody else cannot open the form or the settings page", async ({ page }) => {
  expect(form).not.toBe("");
  await signIn(page, EMPLOYEE);
  for (const path of [form, "/people/leave/duty"]) {
    await page.goto(path);
    await expect(page.getByText("Page not found")).toBeVisible({ timeout: SETTLE });
  }
});
