import { expect, test, type Page } from "playwright/test";

import { week } from "./governance-helpers";
import { setSickLeaveEntry } from "./sick-leave-entry";

/**
 * Leave is never recorded twice for the same day (v0.235.0), on STAGING:
 * the employee sends a day of sick leave (through the governed route where
 * production uses it; one day needs no certificate), then that day is refused
 * for vacation and for personal leave, by name, before Continue. Withdrawn,
 * the day is free again. (Vacation itself can't be sent on a fresh copy: the
 * each-year wait refuses it.)
 */
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const WEEKS_AHEAD = 15;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !process.env.E2E_ADMIN_EMAIL || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(300_000);

// These days are ahead: sick leave normally waits until the day has passed.
test.beforeAll(({ browser }) => setSickLeaveEntry(browser, "ANY_TIME"));
test.afterAll(({ browser }) => setSickLeaveEntry(browser, "AFTER_DAY"));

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
  await form.getByLabel("First day").fill(from);
  await form.getByLabel("Last day").fill(to);
  return form;
}

/** Send one day of sick leave; returns the request id. */
async function sendSickDay(page: Page, on: string): Promise<string> {
  const form = await pickDays(page, /sick leave/i, on, on);
  await form.getByRole("button", { name: "Continue" }).click();
  for (let i = 0; i < 6 && !(await form.getByRole("heading", { name: /check your request/i }).isVisible()); i += 1) {
    await form.getByRole("button", { name: "Continue" }).click();
    await page.waitForTimeout(500);
  }
  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL(/\/leave\/(?!new)[a-z0-9]{10,}/, { timeout: 60_000 });
  return new URL(page.url()).pathname.split("/").pop()!;
}

test("leave can't be recorded twice for the same day, whatever the type", async ({ page }) => {
  await signIn(page);
  const { from } = week(WEEKS_AHEAD);
  const wednesday = new Date(`${from}T00:00:00.000Z`);
  wednesday.setUTCDate(wednesday.getUTCDate() + 2);
  const day = wednesday.toISOString().slice(0, 10);
  const id = await sendSickDay(page, day);
  await page.goto(`/people/leave/${id}`);
  const number = (await page.getByText(/LR-\d+-\d+/).first().innerText()).match(/LR-\d+-\d+/)?.[0] ?? "";
  expect(number, "request number on the page").not.toBe("");

  // That day inside a week of vacation: refused in the form, by name.
  let form = await pickDays(page, /vacation/i, from, week(WEEKS_AHEAD).to);
  const taken = form.getByTestId("leave-days-taken");
  await expect(taken).toBeVisible({ timeout: SETTLE });
  await expect(taken).toContainText("You already have Sick Leave on these days");
  await expect(taken).toContainText(number);
  await expect(taken).toContainText("Leave can't be recorded twice for the same day.");
  await expect(form.getByRole("button", { name: "Continue" })).toBeDisabled();

  // Personal leave on the same day: the same.
  form = await pickDays(page, /personal leave/i, day, day);
  await expect(form.getByTestId("leave-days-taken")).toContainText(number, { timeout: SETTLE });
  await expect(form.getByRole("button", { name: "Continue" })).toBeDisabled();

  // The next day is free.
  const next = new Date(wednesday);
  next.setUTCDate(next.getUTCDate() + 1);
  form = await pickDays(page, /personal leave/i, next.toISOString().slice(0, 10), next.toISOString().slice(0, 10));
  await page.waitForTimeout(2_000);
  await expect(form.getByTestId("leave-days-taken")).toHaveCount(0);

  // Withdrawn, the day is free again.
  await page.goto(`/people/leave/${id}`);
  await page.getByText("Withdraw request").first().click();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByText(/Withdrawn/).first()).toBeVisible({ timeout: SETTLE });
  form = await pickDays(page, /personal leave/i, day, day);
  await page.waitForTimeout(2_000);
  await expect(form.getByTestId("leave-days-taken")).toHaveCount(0);
});
