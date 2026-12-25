import { expect, test, type Browser, type Page } from "playwright/test";

import { applyForLeave } from "./governance-helpers";
import { LEAVE_GOVERNED } from "./leave-mode";

/**
 * Home keeps itself current on STAGING (writes disposable staging data): the
 * approver has Home open, the employee applies for leave elsewhere, and the
 * request appears in the approver's Needs you without a reload.
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const APPROVER = process.env.E2E_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(
  !/:3443\b/.test(BASE) || !EMPLOYEE || !APPROVER || !PASSWORD || !LEAVE_GOVERNED,
  "staging only, with leave on the governance engine",
);
test.describe.configure({ timeout: 240_000 });

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  return page;
}

test("a new request reaches an open Home without a reload", async ({ browser }) => {
  const approver = await signedIn(browser, APPROVER);
  await approver.goto("/");
  await expect(approver.getByTestId("needs-you-focus")).toBeVisible();
  // Marks this page load: a reload would lose it.
  await approver.evaluate(() => ((window as Window & { __sameLoad?: boolean }).__sameLoad = true));

  const employee = await signedIn(browser, EMPLOYEE);
  // Vacation opens in the twelfth month of each contract year, so a week next December.
  const requestId = await applyForLeave(employee, 50);
  await employee.context().close();

  // The shared count check runs every 30 s while the tab shows.
  await expect(approver.getByTestId("needs-you-focus")).toHaveAttribute(
    "data-item-ids",
    new RegExp(`(^| )leave-${requestId}( |$)`),
    { timeout: 90_000 },
  );
  expect(await approver.evaluate(() => (window as Window & { __sameLoad?: boolean }).__sameLoad)).toBe(true);
  await approver.context().close();
});
