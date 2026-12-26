import { expect, test, type Page } from "playwright/test";

/**
 * Documents running out, on STAGING: HR's page, Home, the calendar and the
 * setting, then the person's own phone page. run-e2e.sh files four documents
 * for the test employee, runs the daily reminders before this and again after
 * it, and checks the database.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_ID = process.env.E2E_EMPLOYEE_ID ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const READY = process.env.E2E_EXPIRY_READY ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const PAGE = "/people/documents/expiring";
const SETTLE = { timeout: 45_000 };
const COPY = { name: "new-copy.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% e2e new copy\n%%EOF\n") };

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD || !READY, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 20_000, navigationTimeout: 45_000 });
test.describe.configure({ mode: "serial" });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/expiry-${name}.png`, fullPage: true });
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const row = (page: Page, key: string) => page.getByTestId(`expiring-${key}`);

test("HR sees, renews, takes back and stops", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, ADMIN);
  await page.goto(PAGE);
  await expect(page.getByRole("heading", { name: "Expired", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "In the next 30 days" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Later", exact: true })).toBeVisible();
  await expect(row(page, "credential-e2e-expiry-work")).toContainText("7 days ago");
  await expect(row(page, "credential-e2e-expiry-work")).toContainText("HR only");
  await expect(row(page, "credential-e2e-expiry-permit")).toContainText("was reminded");
  await noSideScroll(page);
  await shot(page, "1-list");

  // An empty form says what is missing and keeps nothing.
  const training = row(page, "training-e2e-expiry-aid");
  await training.getByRole("button", { name: /^Add new copy/ }).click();
  const form = page.getByTestId("renew-form");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Enter the new expiry date.")).toBeVisible(SETTLE);
  await expect(form.getByText("Add a copy of the new one.")).toBeVisible();
  await form.getByLabel("New expiry date").fill(inDays(730));
  await form.getByLabel("Day it was finished").fill(inDays(-1));
  await form.getByLabel("Copy of the new one").setInputFiles(COPY);
  // Each warning goes once its field is filled.
  await expect(form.getByRole("alert")).toHaveCount(0);
  await shot(page, "2-form");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "is saved. Reminders start again before" })).toBeVisible(SETTLE);
  await expect(training).toHaveCount(0);
  await expect(page.getByTestId("expiring-renewed")).toContainText("First aid");
  await shot(page, "3-saved");

  // Undo brings the old one back.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(training).toBeVisible(SETTLE);

  // Not needed, taken back, then for good, and found again at the bottom.
  const work = row(page, "credential-e2e-expiry-work");
  await work.getByRole("button", { name: /not needed$/ }).click();
  await expect(work).toHaveCount(0, SETTLE);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(work).toBeVisible(SETTLE);
  await work.getByRole("button", { name: /not needed$/ }).click();
  await expect(work).toHaveCount(0, SETTLE);
  const stopped = page.getByTestId("expiring-stopped");
  await stopped.locator("summary").click();
  await expect(stopped.getByRole("button", { name: /about Work permit again/ })).toBeVisible();
});

test("Home, To do and the calendar show it to HR", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, ADMIN);
  await page.goto("/");
  const coming = page.getByTestId("dashboard-coming-up").getByRole("link", { name: /driver's permit runs out/ });
  await expect(coming).toBeVisible(SETTLE);
  await expect(coming).toContainText(/Only HR( and \S+)? sees? this/);
  await shot(page, "4-home");
  await coming.click();
  await page.waitForURL((url) => url.pathname === PAGE);
  await expect(page.getByTestId("renew-form")).toBeVisible();

  await page.goto("/notifications?type=document");
  await expect(page.getByText(/'s driver's permit/).first()).toBeVisible(SETTLE);
  await shot(page, "5-todo-hr");
});

test("the setting is saved and kept", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, ADMIN);
  await page.goto("/settings/employment#document-reminders");
  const card = page.getByTestId("document-reminders");
  const first = card.getByLabel("First reminder (days before)");
  await expect(first).toHaveValue("60");
  await expect(card.getByLabel(/^HR/)).toBeDisabled();
  await shot(page, "6-settings");
  await first.fill("45");
  await card.getByLabel(/^Their manager/).check();
  await card.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved. Reminders follow this from the next check.")).toBeVisible(SETTLE);
  await page.reload();
  await expect(first).toHaveValue("45");
  await expect(card.getByLabel(/^Their manager/)).toBeChecked();
  await first.fill("60");
  await card.getByLabel(/^Their manager/).uncheck();
  await card.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved. Reminders follow this from the next check.")).toBeVisible(SETTLE);
});

test("the person adds the new one from a phone", async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await signIn(page, EMPLOYEE);
  await page.goto("/notifications?type=document");
  await expect(page.getByText("Your driver's permit").first()).toBeVisible(SETTLE);
  await noSideScroll(page);

  // The HR-only one is not theirs to see: not its name, not the form. (The
  // page streams, so the answer's status is 200 even when nothing is found.)
  const hidden = await page.goto("/me/renew/credential/e2e-expiry-work");
  await expect(page.getByText(/not found|couldn.t find/i).first()).toBeVisible(SETTLE);
  await expect(page.getByTestId("renew-my-document")).toHaveCount(0);
  expect(await hidden!.text()).not.toMatch(/work permit/i);

  await page.goto("/me/renew/credential/e2e-expiry-permit");
  await expect(page.getByRole("heading", { name: /^Your driver's permit runs out in \d+ days$/ })).toBeVisible();
  await noSideScroll(page);
  await shot(page, "7-phone");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Add a copy of the new one.")).toBeVisible(SETTLE);
  await page.getByLabel("New expiry date").fill(inDays(1000));
  await page.getByLabel("Number on it").fill("E2E-NEW-1");
  await page.getByLabel("Copy of the new one").setInputFiles(COPY);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Your new driver's permit is saved" })).toBeVisible(SETTLE);
  await noSideScroll(page);
  await shot(page, "8-phone-saved");
  await page.goto("/notifications?type=document");
  await expect(page.getByText("Your driver's permit")).toHaveCount(0);
  await context.close();
});

test("HR sees who added it, and the file keeps both", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, ADMIN);
  await page.goto(PAGE);
  await expect(page.getByTestId("expiring-renewed")).toContainText(/Driver's permit/);
  await expect(page.getByTestId("expiring-renewed")).toContainText(/Added by /);
  await shot(page, "9-renewed");
  await page.goto(`/people/employees/${EMPLOYEE_ID}/documents`);
  await expect(page.getByText("Replaced", { exact: true }).first()).toBeVisible(SETTLE);
  await shot(page, "10-file");

  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
  const phone = await context.newPage();
  await signIn(phone, ADMIN);
  await phone.goto(`${PAGE}?add=training-e2e-expiry-aid`);
  await expect(phone.getByTestId("renew-form")).toBeVisible();
  await noSideScroll(phone);
  await shot(phone, "11-list-phone");
  await context.close();
});
