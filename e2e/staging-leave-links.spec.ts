import { expect, test, type Page } from "playwright/test";

import { week } from "./governance-helpers";

/**
 * Leave that takes its days from another leave, on STAGING (Leave Policy
 * Studio, step 4): HR adds a leave that shares vacation's days and counts
 * calendar days; the employee sees where the days come from, and vacation
 * goes down and back up. The request is withdrawn and the leave type
 * switched off after.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const WEEKS_AHEAD = 21;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, actionTimeout: 30_000, viewport: { width: 1440, height: 900 } });
test.setTimeout(240_000);

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

const picture = (page: Page, name: string) => page.screenshot({ path: `/out/links-${name}.png`, fullPage: true });
/** Vacation left, in the leave year of that day, after one day of this leave. */
async function leftAfterOneDay(page: Page, name: string, day: string) {
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  await form.getByRole("button", { name: new RegExp(name) }).click({ timeout: SETTLE });
  await form.getByLabel("First day").fill(day);
  await form.getByLabel("Last day").fill(day);
  await expect(form.getByTestId("leave-days-result")).toContainText("1 calendar day");
  return Number(/([\d.]+) days? left/.exec(await form.getByTestId("leave-linked-days").innerText())?.[1]);
}

test("leave that shares vacation's days takes them from vacation, and gives them back", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const stamp = String(Date.now()).slice(-6);
  const name = `E2E casual leave ${stamp}`;

  await signIn(page, ADMIN);
  await page.goto("/people/leave/types/new");
  await page.locator('[name="code"]').fill(`CL${stamp}`);
  await page.locator('[name="name"]').fill(name);
  await page.locator('[name="category"]').selectOption("OTHER");
  const link = page.getByTestId("leave-balance-link");
  await link.getByLabel(/It has no days of its own/).check();
  await link.getByLabel("The other leave", { exact: true }).selectOption({ label: "Vacation Leave" });
  await page.getByTestId("leave-day-count").getByLabel(/^Calendar days/).check();
  const save = page.getByRole("button", { name: /^(Create|Save|Add)/ }).last();
  // Its own balance is still ticked: refused in plain words, and nothing typed is lost.
  await save.click();
  await expect(link.getByRole("alert")).toContainText("Untick", { timeout: SETTLE });
  await expect(link.getByLabel("The other leave", { exact: true }).locator("option:checked")).toHaveText("Vacation Leave");
  await picture(page, "settings");
  await page.getByLabel("Uses a balance of days").uncheck();
  await save.click();
  await page.waitForURL(/\/leave\/types\/(?!new)[a-z0-9]{10,}$/, { timeout: SETTLE });
  await expect(page.getByText("Uses Vacation Leave")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByText("Counted in calendar days")).toBeVisible();
  const settings = new URL(page.url()).pathname;

  await signIn(page, EMPLOYEE);
  // The leave falls in a later leave year, so that year's days are compared.
  const later = week(WEEKS_AHEAD + 1).from;
  const before = await leftAfterOneDay(page, name, later);
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  const card = form.getByRole("button", { name: new RegExp(name) });
  await expect(card).toContainText("left", { timeout: SETTLE });
  await card.click();
  // Friday to Sunday: three calendar days, one of them worked.
  const friday = week(WEEKS_AHEAD).to;
  const sunday = new Date(Date.parse(`${friday}T00:00:00Z`) + 2 * 86_400_000).toISOString().slice(0, 10);
  await form.getByLabel("First day").fill(friday);
  await form.getByLabel("Last day").fill(sunday);
  await expect(form.getByTestId("leave-days-result")).toContainText("3 calendar days");
  await expect(form.getByTestId("leave-linked-days")).toContainText("These days come from Vacation Leave");
  await picture(page, "form");
  await page.setViewportSize({ width: 390, height: 844 });
  await picture(page, "phone");
  await page.setViewportSize({ width: 1440, height: 900 });
  const next = form.getByRole("button", { name: "Continue" });
  for (let i = 0; i < 7 && !(await form.getByRole("heading", { name: /check your request/i }).isVisible()); i += 1) {
    await next.click();
    await page.waitForTimeout(500);
  }
  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL(/\/leave\/(?!new)[a-z0-9]{10,}/, { timeout: 60_000 });
  const request = new URL(page.url()).pathname;
  expect(await leftAfterOneDay(page, name, later), "three days held").toBe(before - 3);

  await page.goto(request);
  await page.getByText("Withdraw request").first().click();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByText(/Withdrawn/).first()).toBeVisible({ timeout: SETTLE });
  expect(await leftAfterOneDay(page, name, later), "and given back").toBe(before);

  await signIn(page, ADMIN);
  await page.goto(`${settings}/edit`);
  await page.getByLabel("Active", { exact: true }).uncheck();
  await page.locator('main button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname === settings, { timeout: SETTLE });
  expect(errors).toEqual([]);
});
