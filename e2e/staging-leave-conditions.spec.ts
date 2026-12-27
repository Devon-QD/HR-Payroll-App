import { expect, test, type Page } from "playwright/test";

import { week } from "./governance-helpers";

/**
 * Leave that a law sets conditions on, on STAGING: pay in calendar-day steps
 * made up to full pay with the NIS benefit; service, notice and a statement
 * asked for; paid once in a number of months. The request is withdrawn and
 * the leave type switched off after.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, actionTimeout: 30_000, viewport: { width: 1440, height: 900 } });
test.setTimeout(300_000);

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

const picture = (page: Page, name: string) => page.screenshot({ path: `/out/conditions-${name}.png`, fullPage: true });
const after = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

test("conditions on leave are set, asked for and kept", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const stamp = String(Date.now()).slice(-6);
  const name = `E2E birth leave ${stamp}`;

  await signIn(page, ADMIN);
  await page.goto("/people/leave/types/new");
  await page.locator('[name="code"]').fill(`BL${stamp}`);
  await page.locator('[name="name"]').fill(name);
  await page.getByLabel("Uses a balance of days").uncheck();
  await page.locator('[name="category"]').selectOption("OTHER");
  const nis = page.getByTestId("leave-nis-benefit-rule");
  await expect(nis).toHaveCount(0);
  await page.getByTestId("leave-offsets-nis-benefit").getByRole("checkbox").check();
  await nis.getByLabel(/Make it up to full pay/).check();
  const save = page.getByRole("button", { name: /^(Create|Save|Add)/ }).last();
  // It needs steps: full pay has nothing to make up.
  await save.click();
  await expect(page.getByText("To make pay up to full pay, pay the leave in steps")).toBeVisible({ timeout: SETTLE });
  await expect(nis.getByLabel(/Make it up to full pay/)).toBeChecked();
  await page.getByLabel("Pay in steps").check();
  for (const [label, value] of [["Step 1 days", "30"], ["Step 1 pay %", "100"], ["Step 2 days", "60"], ["Step 2 pay %", "50"]] as const) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByLabel(/^Calendar days, weekends/).check();
  await page.getByTestId("leave-counts-for-gratuity").getByRole("checkbox").check();
  await picture(page, "leave-type");
  await save.click();
  await page.waitForURL(/\/leave\/types\/(?!new)[a-z0-9]{10,}$/, { timeout: SETTLE });
  const settings = new URL(page.url()).pathname;
  await page.goto(`${settings}/edit`);
  await expect(nis.getByLabel(/Make it up to full pay/)).toBeChecked({ timeout: SETTLE });
  await expect(page.getByLabel(/^Calendar days, weekends/)).toBeChecked();
  await expect(page.getByTestId("leave-counts-for-gratuity").getByRole("checkbox")).toBeChecked();

  await page.goto(settings);
  await page.getByTestId("leave-type-events").getByText("Open events").click();
  await page.getByRole("button", { name: "Set up events" }).click();
  const draft = page.getByTestId("leave-event-draft");
  await draft.getByRole("button", { name: "Add an event" }).click();
  await draft.getByLabel("Event", { exact: true }).fill("Birth");
  await draft.getByText("Who can have it, notice and pay").click();
  await draft.getByLabel(/^Months of service by the event/).fill("1");
  await draft.getByLabel(/^Days of notice before the event/).fill("56");
  await draft.getByLabel(/^Paid once in/).fill("24");
  await draft.getByLabel(/^What they must confirm/).fill("I intend to return to work after this leave");
  await expect(draft.getByTestId("leave-event-row")).toContainText("Ask at least 56 days before the event · Paid once in 24 months, then without pay");
  await picture(page, "event");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "no sideways scroll on a phone").toBeLessThanOrEqual(1);
  await picture(page, "event-phone");
  await page.setViewportSize({ width: 1440, height: 900 });
  await draft.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible({ timeout: SETTLE });
  const activate = page.getByTestId("leave-event-activate");
  await activate.getByLabel(/I have checked/).check();
  await activate.getByRole("button", { name: "Activate version 1" }).click();
  await expect(page.getByTestId("leave-event-history")).toContainText("Needs 1 month of service by the date of the event", { timeout: SETTLE });

  await signIn(page, EMPLOYEE);
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  await form.getByRole("button", { name: new RegExp(name) }).click({ timeout: SETTLE });
  const day = week(20).from;
  const today = new Date().toISOString().slice(0, 10);
  await form.getByLabel("First day").fill(day);
  await form.getByLabel("Last day").fill(day);
  await form.getByLabel("Event", { exact: true }).selectOption({ label: "Birth" });
  await form.getByLabel("Date of the event").fill(after(today, 30));
  await expect(form.getByTestId("leave-event-conditions")).toContainText("Ask at least 56 days before the event");
  const next = form.getByRole("button", { name: "Continue" });
  await expect(next).toBeDisabled();
  await form.getByTestId("leave-event-statement").check();
  await picture(page, "form");
  const toReview = async () => {
    await next.click();
    for (let i = 0; i < 6 && !(await form.getByRole("heading", { name: /check your request/i }).isVisible()); i += 1) {
      await next.click();
      await page.waitForTimeout(500);
    }
  };
  await toReview();
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText(/at least 56 days before the event/).first()).toBeVisible({ timeout: SETTLE });
  await picture(page, "too-late");

  // The same request, for a date far enough away.
  await page.goto("/me/leave/new");
  await form.getByRole("button", { name: new RegExp(name) }).click({ timeout: SETTLE });
  await form.getByLabel("First day").fill(day);
  await form.getByLabel("Last day").fill(day);
  await form.getByLabel("Event", { exact: true }).selectOption({ label: "Birth" });
  await form.getByLabel("Date of the event").fill(after(day, 40));
  await form.getByTestId("leave-event-statement").check();
  await toReview();
  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL(/\/leave\/(?!new)[a-z0-9]{10,}/, { timeout: 60_000 });
  await expect(page.getByTestId("leave-event-confirmed")).toHaveText("Confirmed: I intend to return to work after this leave", { timeout: SETTLE });
  await picture(page, "request");
  await page.getByText("Withdraw request").first().click();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByText(/Withdrawn/).first()).toBeVisible({ timeout: SETTLE });

  await signIn(page, ADMIN);
  await page.goto(`${settings}/edit`);
  await page.getByLabel("Active", { exact: true }).uncheck();
  await page.locator('main button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname === settings, { timeout: SETTLE });
  expect(errors).toEqual([]);
});
