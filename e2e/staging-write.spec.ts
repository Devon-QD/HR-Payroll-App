import { expect, test, type Page } from "playwright/test";

/**
 * Write-path checks against STAGING ONLY (anonymised, disposable data; the
 * next refresh-staging.sh wipes anything created here). Never point this at
 * production. run-e2e.sh passes credentials and refuses non-staging URLs.
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!/:3443\b/.test(BASE) || !EMPLOYEE || !PASSWORD, "write tests run against staging (:3443) only");
test.use({ ignoreHTTPSErrors: true });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/**
 * The nth weekday from 45 days ahead, n changing every minute, so reruns never
 * pick the same day. Relative to today so it stays inside the employee's
 * contract (a later leave/contract year is opened when leave is booked in it);
 * the other write specs use later windows, so they never clash.
 */
function uniqueWeekday(): string {
  let n = Math.floor(Date.now() / 60_000) % 100;
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 45));
  while (true) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && n-- === 0) break;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return d.toISOString().slice(0, 10);
}

function nextWeekday(day: string): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  do d.setUTCDate(d.getUTCDate() + 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

test("employee submits a one-day personal leave request through the wizard", async ({ page }) => {
  let day = uniqueWeekday();
  await signIn(page, EMPLOYEE);
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();

  await form.getByRole("button", { name: /Personal Leave/ }).click();
  await form.getByRole("button", { name: "Continue" }).click();
  // A public holiday has nothing to charge, so the app does not go on: take
  // the next weekday. Four in a row (Easter) is the longest run to expect.
  const next = form.getByRole("button", { name: "Continue" });
  for (let tries = 0; ; tries += 1) {
    await form.getByLabel("Start date").fill(day);
    await form.getByLabel("End date").fill(day);
    await next.click();
    await expect(form.getByText("Chargeable days")).toBeVisible();
    if (tries === 4 || (await expect(next).toBeEnabled({ timeout: 5_000 }).then(() => true, () => false))) break;
    await form.getByRole("button", { name: "Back" }).click();
    day = nextWeekday(day);
  }
  await next.click();
  await form.getByLabel("Comment for approver").fill("E2E staging check");
  await form.getByRole("button", { name: "Continue" }).click();
  await expect(form.getByRole("heading", { name: /authorization route/i })).toBeVisible();
  await form.getByRole("button", { name: "Continue" }).click();
  await expect(form.getByRole("heading", { name: /review & submit/i })).toBeVisible();
  await expect(form.getByText(/overlap/i)).toHaveCount(0);

  // Double-submit fix: reaching Review must not have created the request.
  await page.waitForTimeout(1_000);
  await expect(page).toHaveURL(/\/leave\/new/);
  await page.getByRole("button", { name: "Submit request" }).click();
  await page.waitForURL((url) => !url.pathname.endsWith("/leave/new"), { timeout: 30_000 });
  await expect(page.locator("main").getByText(/LR-\d{8}-\d{4}/).first()).toBeVisible();

  await page.goto("/me/leave");
  // The app shows "20 Sep 2027"; Node's en-GB short month may be "Sept", so accept both.
  const [y, m, d] = day.split("-").map(Number);
  const month = new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" }).slice(0, 3);
  const shown = new RegExp(`\\b${d} ${month}t? ${y}\\b`);
  await expect(page.getByText(day).or(page.getByText(shown)).first()).toBeVisible();
});

test("HR sees pending leave in the leave workspace", async ({ page }) => {
  test.skip(!ADMIN, "Set E2E_ADMIN_EMAIL");
  await signIn(page, ADMIN);
  const response = await page.goto("/people/leave");
  expect(response?.status()).toBeLessThan(400);
  await expect(page.locator("body")).toContainText(/LR-\d{8}-\d{4}/);
});

test("year-end: payroll starts next year's draft tax profiles from the readiness checklist", async ({ page }) => {
  const now = new Date();
  const month = now.getUTCMonth() + 1;
  test.skip(month > 3 && month < 10, "the checklist shows October to March only");
  const taxYear = month >= 10 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();

  await signIn(page, ADMIN);
  await page.goto("/payroll");
  const card = page.getByTestId("tax-year-checklist");
  await expect(card).toContainText(new RegExp(`(Get ready|Ready) for ${taxYear}`));
  const start = card.getByTestId("start-tax-year-profiles");
  if ((await start.count()) > 0) {
    await start.click();
    await page.getByRole("button", { name: "Start profiles" }).click();
    // The card refreshes: everyone has a profile, so the button is gone, and
    // a reload offers nothing more to start.
    await expect(card.getByTestId("start-tax-year-profiles")).toHaveCount(0, { timeout: 15_000 });
    await page.reload();
    await expect(card.getByTestId("start-tax-year-profiles")).toHaveCount(0);
  }
  await expect(card).toContainText(new RegExp(`(\\d+) of \\1 have a ${taxYear} profile`));
});
