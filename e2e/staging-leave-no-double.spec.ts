import { expect, test, type Page } from "playwright/test";

import { applyForLeave, week } from "./governance-helpers";

/**
 * Leave is never recorded twice for the same day (v0.235.0), on STAGING:
 * the employee sends a week of vacation (through the governed route where
 * production uses it), then any of those days is refused for vacation and for
 * sick leave, by name, before Continue. Withdrawn, the days are free again.
 */
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const WEEKS_AHEAD = 15;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(300_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(EMPLOYEE);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

/** Open the form, choose the type, and put in the dates. */
async function pickDays(page: Page, type: RegExp, from: string, to: string) {
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  await form.getByRole("button", { name: type }).first().click();
  await form.getByRole("button", { name: "Continue" }).click();
  await form.getByLabel("Start date").fill(from);
  await form.getByLabel("End date").fill(to);
  return form;
}

test("leave can't be recorded twice for the same day, whatever the type", async ({ page }) => {
  await signIn(page);
  const id = await applyForLeave(page, WEEKS_AHEAD);
  const { from, to } = week(WEEKS_AHEAD);
  await page.goto(`/people/leave/${id}`);
  const number = (await page.getByText(/LR-\d+-\d+/).first().innerText()).match(/LR-\d+-\d+/)?.[0] ?? "";
  expect(number, "request number on the page").not.toBe("");

  // The last day of that week, as vacation: refused in the form, by name.
  let form = await pickDays(page, /vacation/i, to, to);
  const taken = form.getByTestId("leave-days-taken");
  await expect(taken).toBeVisible({ timeout: SETTLE });
  await expect(taken).toContainText(`You already have`);
  await expect(taken).toContainText(number);
  await expect(taken).toContainText("Leave can't be recorded twice for the same day.");
  await expect(form.getByRole("button", { name: "Continue" })).toBeDisabled();

  // Sick leave on its first day: the same.
  form = await pickDays(page, /sick leave/i, from, from);
  await expect(form.getByTestId("leave-days-taken")).toContainText(number, { timeout: SETTLE });
  await expect(form.getByRole("button", { name: "Continue" })).toBeDisabled();

  // The day after the week is free.
  const after = new Date(`${to}T00:00:00.000Z`);
  after.setUTCDate(after.getUTCDate() + 3);
  form = await pickDays(page, /vacation/i, after.toISOString().slice(0, 10), after.toISOString().slice(0, 10));
  await page.waitForTimeout(2_000);
  await expect(form.getByTestId("leave-days-taken")).toHaveCount(0);

  // Withdrawn, the days are free again.
  await page.goto(`/people/leave/${id}`);
  await page.getByText("Withdraw request").first().click();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByText(/Withdrawn/).first()).toBeVisible({ timeout: SETTLE });
  form = await pickDays(page, /vacation/i, from, to);
  await page.waitForTimeout(2_000);
  await expect(form.getByTestId("leave-days-taken")).toHaveCount(0);
  await expect(form.getByRole("button", { name: "Continue" })).toBeEnabled();
});
