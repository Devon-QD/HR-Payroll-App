import { expect, test, type Page } from "playwright/test";

import { week } from "./governance-helpers";

/**
 * Leave without a balance, given for an event, on STAGING (Leave Policy
 * Studio, step 2): HR adds the leave and its events; the employee is asked
 * what it is for; the person deciding is told only that HR has the details. The request is
 * withdrawn and the leave type switched off after.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const OTHER = process.env.E2E_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const WEEKS_AHEAD = 21;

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

/** From the dates to "Check your request". */
async function toReview(page: Page) {
  const form = page.locator("form").first();
  const next = form.getByRole("button", { name: "Continue" });
  await next.click();
  for (let i = 0; i < 6 && !(await form.getByRole("heading", { name: /check your request/i }).isVisible()); i += 1) {
    await next.click();
    await page.waitForTimeout(500);
  }
}

const picture = (page: Page, name: string) => page.screenshot({ path: `/out/events-${name}.png`, fullPage: true });

test("leave for an event asks what it is for and keeps it private", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const stamp = String(Date.now()).slice(-6);
  const name = `E2E family leave ${stamp}`;

  await signIn(page, ADMIN);
  await page.goto("/people/leave/types/new");
  await page.locator('[name="code"]').fill(`EV${stamp}`);
  await page.locator('[name="name"]').fill(name);
  await page.getByLabel("Uses a balance of days").uncheck();
  await page.locator('[name="category"]').selectOption("OTHER");
  await page.getByRole("button", { name: /^(Create|Save|Add)/ }).last().click();
  // Saving opens the new leave type.
  await page.waitForURL(/\/leave\/types\/(?!new)[a-z0-9]{10,}$/, { timeout: SETTLE });
  await page.getByTestId("leave-type-events").getByText("Open events").click();
  await page.getByRole("button", { name: "Set up events" }).click();
  const draft = page.getByTestId("leave-event-draft");
  await draft.getByRole("button", { name: "Add an event" }).click();
  await draft.getByLabel("Event", { exact: true }).fill("Death in the family");
  await draft.getByLabel(/^Who it may concern/).fill("Parent\nSpouse");
  await draft.getByLabel(/^Days for each event/).fill("2");
  await picture(page, "draft");
  await draft.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible({ timeout: SETTLE });
  const activate = page.getByTestId("leave-event-activate");
  await activate.getByLabel(/I have checked/).check();
  await activate.getByRole("button", { name: "Activate version 1" }).click();
  await expect(page.getByTestId("leave-event-history")).toContainText("Up to 2 working days for each event", { timeout: SETTLE });
  const settings = new URL(page.url()).pathname.replace(/\/events$/, "");
  await page.setViewportSize({ width: 390, height: 844 });
  await picture(page, "phone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "no sideways scroll on a phone").toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1440, height: 900 });

  await signIn(page, EMPLOYEE);
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  const card = form.getByRole("button", { name: new RegExp(name) });
  await expect(card).toContainText("No balance", { timeout: SETTLE });
  await card.click();
  const day = week(WEEKS_AHEAD).from;
  await form.getByLabel("First day").fill(day);
  await form.getByLabel("Last day").fill(day);
  const next = form.getByRole("button", { name: "Continue" });
  await expect(next).toBeDisabled();
  await form.getByLabel("Event", { exact: true }).selectOption({ label: "Death in the family" });
  await form.getByLabel("Who does it concern?").selectOption("Parent");
  await form.getByLabel("Date of the event").fill(day);
  await form.getByLabel(/^Private note/).fill("Browser check");
  await expect(form.getByTestId("leave-event-left")).toHaveText("1 of 2 days for this event left after this.");
  await picture(page, "form");
  await toReview(page);
  await expect(form.getByTestId("leave-event-review")).toContainText("Death in the family");
  await picture(page, "review");
  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL(/\/leave\/(?!new)[a-z0-9]{10,}/, { timeout: 60_000 });
  await expect(page.getByTestId("leave-event-detail")).toContainText("Browser check", { timeout: SETTLE });
  await picture(page, "request");
  let request = new URL(page.url()).pathname;
  const number = (await page.getByText(/^LR-\d{8}-\d+$/).first().innerText()).trim();

  if (OTHER) {
    await signIn(page, OTHER);
    await page.goto(request.replace("/me/leave/", "/people/leave/"));
    // Wait for the request itself: a page still loading hides everything.
    await expect(page.getByTestId("leave-event-hidden")).toBeVisible({ timeout: SETTLE });
    await expect(page.getByText(/Death in the family|Browser check/)).toHaveCount(0);
    expect(await page.content()).not.toMatch(/Death in the family|Browser check/);
    await picture(page, "approver");
    // Their own approvals name the leave; the list of everyone's says only "Leave".
    await page.goto("/people/leave?status=waiting");
    const row = page.locator("main").getByRole("row").filter({ hasText: number, hasNotText: name });
    await expect(row.first()).toContainText("Leave", { timeout: SETTLE });
    await picture(page, "list");

    // Sent back: the employee's form still holds the event, and can be sent again.
    await page.goto(request);
    const decision = page.getByTestId("governed-decision");
    await decision.getByLabel("Comment").fill("Browser test: please check the dates.");
    await decision.getByRole("button", { name: "Return for correction" }).click();
    await expect(decision).toHaveCount(0, { timeout: SETTLE });
    await signIn(page, EMPLOYEE);
    await page.goto(`/me/leave/new?correct=${request.split("/").pop()}`);
    await expect(form.getByLabel("Event", { exact: true }).locator("option:checked")).toHaveText("Death in the family", { timeout: SETTLE });
    await expect(form.getByLabel("Who does it concern?")).toHaveValue("Parent");
    await expect(form.getByLabel("Date of the event")).toHaveValue(day);
    await expect(form.getByLabel(/^Private note/)).toHaveValue("Browser check");
    await picture(page, "correction");
    await toReview(page);
    await page.getByRole("button", { name: "Send request" }).click();
    await page.waitForURL(/\/leave\/(?!new)[a-z0-9]{10,}/, { timeout: 60_000 });
    await expect(page.getByTestId("leave-event-detail")).toContainText("Browser check", { timeout: SETTLE });
    request = new URL(page.url()).pathname;
  }

  await signIn(page, EMPLOYEE);
  await page.goto(request);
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
