import { expect, test, type Browser, type Page } from "playwright/test";

import { applyForLeave } from "./governance-helpers";
import { LEAVE_GOVERNED } from "./leave-mode";

/**
 * Home's side panel on STAGING (writes disposable staging data):
 *  - the employee applies for leave
 *  - their approver finds it in Needs you, opens it in the side panel without
 *    leaving Home, reads the dates and signs
 *  - the panel closes, the item leaves Home, and the request moved on
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const APPROVER = process.env.E2E_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(
  !/:3443\b/.test(BASE) || !EMPLOYEE || !APPROVER || !PASSWORD || !LEAVE_GOVERNED,
  "staging only, with leave on the governance engine",
);
test.use({ ignoreHTTPSErrors: true });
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

/** Saved: the panel says so and opens the next decision (or closes after the only one). */
async function savedFromHome(page: Page) {
  const panel = page.getByTestId("home-decision-panel");
  const saved = page.getByTestId("home-decision-saved");
  await expect.poll(async () => (await saved.count()) > 0 || (await panel.count()) === 0, { timeout: 30_000 }).toBe(true);
  if (await panel.count()) {
    await expect(saved).toContainText("Saved:");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  }
}

test("an approver signs a leave step from Home's side panel", async ({ browser }) => {
  const employee = await signedIn(browser, EMPLOYEE);
  // Vacation opens in the twelfth month of each contract year, so a week next December.
  const requestId = await applyForLeave(employee, 51);
  await employee.context().close();

  const approver = await signedIn(browser, APPROVER);
  await approver.goto("/");
  const card = approver.getByTestId("needs-you-focus");
  await expect(card).toBeVisible();
  const open = card.locator(`[data-item-id="leave-${requestId}"]`);
  // Bring it into focus: Later puts off whatever is in front.
  for (let turn = 0; turn < 30 && !(await open.isVisible()); turn += 1) {
    await card.getByRole("button", { name: "Later" }).click();
  }
  await expect(open).toBeVisible();
  const url = approver.url();
  await open.click();

  const panel = approver.getByTestId("home-decision-panel");
  await expect(panel.getByTestId("governed-decision")).toBeVisible({ timeout: 30_000 });
  // The item's own line (type and dates) names this request on Home.
  const line = (await approver.getByTestId("home-decision-reason").innerText()).trim();
  expect(line).toMatch(/\d{4}/);
  await expect(panel).toContainText("Dates");
  await expect(panel).toContainText("Asked for");
  expect(approver.url()).toBe(url);
  if (SHOTS) await approver.screenshot({ path: `${SHOTS}/home-decision-panel.png` });

  // Return needs a reason; the sign button does not.
  await expect(panel.getByRole("button", { name: "Return for correction" })).toBeDisabled();
  await panel.getByTestId("governed-decision").getByRole("button").first().click();

  await savedFromHome(approver);
  expect(approver.url()).toBe(url);
  await expect(card.locator(`[data-item-id="leave-${requestId}"]`)).toHaveCount(0, { timeout: 60_000 });
  // Gone from the whole card, not only from focus: reload to be sure.
  await approver.reload();
  await expect(approver.locator("h1").first()).toBeVisible();
  await expect(approver.getByTestId("needs-you-focus")).not.toContainText(line);

  // The request itself moved on: the approver's step is signed.
  await approver.goto(`/people/leave/${requestId}`);
  // Wait for the request itself, not the loading placeholders.
  await expect(approver.getByText("Request #")).toBeVisible({ timeout: 30_000 });
  await expect(approver.getByTestId("governed-decision")).toHaveCount(0);
  if (SHOTS) await approver.screenshot({ path: `${SHOTS}/home-decision-after.png`, fullPage: true });
  await approver.context().close();
});
