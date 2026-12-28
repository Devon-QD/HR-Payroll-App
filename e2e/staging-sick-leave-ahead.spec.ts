import { expect, test } from "playwright/test";

/** Sick leave is entered once the day has passed, on STAGING. Sends nothing. */
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(120_000);

/** YYYY-MM-DD in Trinidad, this many days from today. */
const on = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Port_of_Spain" }).format(new Date(Date.now() + days * 86_400_000));

test("the form stops sick leave for today and ahead, and says why", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(EMPLOYEE);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  await form.getByRole("button", { name: /sick leave/i }).first().click();
  const message = form.getByTestId("leave-sick-ahead");
  for (const day of [on(7), on(0)]) {
    await form.getByLabel("First day").fill(day);
    await form.getByLabel("Last day").fill(day);
    await expect(message).toContainText("after the day has passed", { timeout: SETTLE });
    await expect(form.getByRole("button", { name: "Continue" })).toBeDisabled();
  }
  await form.getByLabel("First day").fill(on(-1));
  await form.getByLabel("Last day").fill(on(-1));
  await expect(message).toHaveCount(0);
  await form.getByRole("button", { name: /vacation/i }).first().click();
  await form.getByLabel("Last day").fill(on(7));
  await expect(message).toHaveCount(0);
});
