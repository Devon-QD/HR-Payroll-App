import { expect, test, type Browser, type Page } from "playwright/test";

import { week } from "./governance-helpers";

/**
 * Plan my leave on Who's Out, on STAGING (writes disposable staging data):
 *  - an employee turns planning on, picks the first and last day on the
 *    calendar, sees the days charged and the balance after, and sends it
 *  - the pick survives moving to another month and back
 *  - their approver plans leave for them (on their behalf) the same way
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_NAME = process.env.E2E_EMPLOYEE_NAME ?? "";
const APPROVER = process.env.E2E_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(BASE) || !EMPLOYEE || !APPROVER || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true });
test.describe.configure({ mode: "serial", timeout: 180_000 });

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

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/plan-leave-${name}.png`, fullPage: true });
}

/** Pick the first and last day on the calendar in planning mode. */
async function pick(page: Page, from: string, to: string) {
  const day = (iso: string) => page.locator(`[data-planning] button[data-day="${iso}"]`);
  await day(from).click();
  await expect(page.getByTestId("leave-planner-hint")).toContainText("Now click the last day");
  await day(to).click();
  await expect(day(from)).toHaveAttribute("aria-pressed", "true");
  await expect(day(to)).toHaveAttribute("aria-pressed", "true");
}

async function sendAndOpen(page: Page, planner: ReturnType<Page["getByTestId"]>) {
  const send = planner.getByTestId("leave-planner-send");
  await expect(send).toBeEnabled({ timeout: 30_000 });
  await send.click();
  await page.waitForURL(/\/leave\/(?!new|calendar)[a-z0-9]{10,}/, { timeout: 60_000 });
  await expect(page.getByText(/Request #/).first()).toBeVisible({ timeout: 30_000 });
}

test("an employee plans a week on the calendar and sends it", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  const { from, to } = week(33);
  await page.goto(`/people/leave/calendar?view=month&anchor=${from}`);
  const toggle = page.getByTestId("plan-leave-toggle");
  await expect(toggle).toHaveText(/Plan my leave/);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  const planner = page.getByTestId("leave-planner");
  await expect(planner).toBeVisible();

  // The first day stays picked across a month change.
  const day = (iso: string) => page.locator(`[data-planning] button[data-day="${iso}"]`);
  await day(from).click();
  await expect(page.getByTestId("leave-planner-hint")).toContainText("Now click the last day");
  const month = from.slice(0, 7);
  const next = new Date(`${month}-01T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  await page.getByRole("link", { name: "Next month" }).click();
  await expect(page).toHaveURL(new RegExp(`anchor=${next.toISOString().slice(0, 7)}`));
  await page.getByRole("link", { name: "Previous month" }).click();
  await expect(page).toHaveURL(new RegExp(`anchor=${month}`));
  await expect(page.getByTestId("leave-planner-hint")).toContainText("Now click the last day");
  await day(to).click();
  await expect(day(from)).toHaveAttribute("aria-pressed", "true");
  await expect(day(to)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("leave-planner-hint")).toContainText(" – ");

  await expect(planner.getByTestId("leave-planner-charged")).toHaveText(/^[1-5] days?$/, { timeout: 30_000 });
  await expect(planner.getByTestId("leave-planner-after")).toHaveText(/-?\d+(\.\d+)? days?/);
  await expect(planner.getByTestId("leave-planner-route")).toBeVisible();
  console.log("employee cover:", await planner.getByTestId("leave-planner-cover").or(planner.getByText(/isn’t on screen/)).first().innerText());
  await expect(planner.getByTestId("leave-planner-full-form")).toHaveAttribute("href", `/me/leave/new?from=${from}&to=${to}`);
  await shot(page, "employee");

  await sendAndOpen(page, planner);
  await page.context().close();
});

test("an approver plans leave for someone who reports to them", async ({ browser }) => {
  const page = await signedIn(browser, APPROVER);
  const { from, to } = week(35);
  await page.goto(`/people/leave/calendar?view=month&anchor=${from}`);
  await page.getByTestId("plan-leave-toggle").click();
  const planner = page.getByTestId("leave-planner");
  await expect(planner).toBeVisible();

  const person = planner.getByTestId("leave-planner-person");
  if (await person.isVisible()) await planner.getByRole("button", { name: "Change" }).click();
  const search = planner.getByTestId("leave-planner-search");
  if (EMPLOYEE_NAME) await search.fill(EMPLOYEE_NAME.split(" ")[0]);
  const people = planner.getByTestId("leave-planner-people");
  const choice = EMPLOYEE_NAME
    ? people.getByRole("button", { name: new RegExp(EMPLOYEE_NAME.split(" ")[0], "i") }).first()
    : people.getByRole("button").filter({ hasNotText: /^Me/ }).first();
  await expect(choice).toBeVisible({ timeout: 30_000 });
  const chosen = ((await choice.locator("span").first().innerText()) || "").trim();
  await choice.click();
  await expect(person).toHaveText(chosen);

  await pick(page, from, to);
  await expect(planner.getByTestId("leave-planner-charged")).toHaveText(/^[1-5] days?$/, { timeout: 30_000 });
  await expect(planner.getByTestId("leave-planner-full-form")).toHaveAttribute("href", /\/people\/leave\/new\?employeeId=/);
  await shot(page, "on-behalf");

  await sendAndOpen(page, planner);
  await expect(page.locator("main")).toContainText(chosen);
  await page.context().close();
});
