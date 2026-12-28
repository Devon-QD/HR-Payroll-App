import { expect, test, type Page } from "playwright/test";

import { week } from "./governance-helpers";
import { setSickLeaveEntry } from "./sick-leave-entry";

/** Exceptions, private medical details and the second check, on STAGING (Leave Policy Studio, step 8). What it adds, it removes. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const OTHER = process.env.E2E_APPROVER_EMAIL ?? "";
const EMPLOYEE_ID = process.env.E2E_EMPLOYEE_ID ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const REASON = "Browser test exception";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !EMPLOYEE_ID || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, actionTimeout: 30_000, viewport: { width: 1440, height: 900 } });
test.setTimeout(240_000);

// These days are ahead: sick leave normally waits until the day has passed.
test.beforeAll(({ browser }) => setSickLeaveEntry(browser, "ANY_TIME"));
test.afterAll(({ browser }) => setSickLeaveEntry(browser, "AFTER_DAY"));

const picture = (page: Page, name: string) => page.screenshot({ path: `/out/exceptions-${name}.png`, fullPage: true });

async function signIn(page: Page, email = ADMIN) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

test("HR adds days with an authorising officer and a document, then takes them back", async ({ page }) => {
  await signIn(page);
  await page.goto(`/people/leave/balances?employeeId=${EMPLOYEE_ID}`);
  const panel = page.getByTestId("leave-overrides");
  await panel.getByRole("button", { name: "Add days" }).click();
  const form = panel.getByTestId("leave-override-extra-form");
  const balance = form.getByLabel("Leave", { exact: true }).locator("option").first();
  const before = await balance.innerText();
  await form.getByLabel("Days to add").fill("1.5");
  await form.getByLabel(/^Reason/).fill(REASON);
  await form.getByLabel(/^Authority/).fill("Test minute 1");
  await expect(form.getByLabel("Authorised by").locator(`option[value=""]`)).toHaveCount(1);
  await form.getByLabel("Authorised by").selectOption({ index: 1 });
  await form.getByLabel("Document (optional)").setInputFiles({ name: "minute.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });
  await picture(page, "add-days");
  await form.getByRole("button", { name: "Add these days" }).click();
  await expect(panel.getByText(REASON)).toBeVisible({ timeout: SETTLE });
  const days = Number(before.match(/([\d.]+) available/)![1]);
  await expect(balance).toHaveText(before.replace(/[\d.]+ available/, `${days + 1.5} available`), { timeout: SETTLE });
  await expect(form.getByLabel("Days to add"), "a second click adds nothing").toHaveValue("");
  const link = panel.getByRole("link", { name: /minute\.pdf/ });
  const file = await page.request.get((await link.getAttribute("href"))!);
  expect(file.status()).toBe(200);
  await picture(page, "recorded");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "no sideways scroll").toBeLessThanOrEqual(0);
  await picture(page, "phone");
  await page.setViewportSize({ width: 1440, height: 900 });

  const row = panel.getByRole("listitem").filter({ hasText: REASON });
  await row.getByRole("button").first().click();
  await page.getByRole("menuitem", { name: /Delete/ }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: /Delete/ }).click();
  await expect(panel.getByText(REASON)).toHaveCount(0, { timeout: SETTLE });
  await expect(balance).toHaveText(before, { timeout: SETTLE });
});

test("the two new settings save and go back; a draft then asks for a second check", async ({ page }) => {
  await signIn(page);
  const toggle = async (form: string, on: boolean) => {
    await page.goto("/people/leave/rules");
    const box = page.getByTestId(form);
    await box.getByRole("checkbox").setChecked(on);
    await box.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Leave rules saved.").first()).toBeVisible({ timeout: SETTLE });
    await page.reload();
    await expect(page.getByTestId(form).getByRole("checkbox")).toBeChecked({ checked: on, timeout: SETTLE });
  };
  await page.goto("/people/leave/rules");
  await expect(page.getByTestId("leave-rules-medical-form").getByRole("checkbox")).toBeChecked({ timeout: SETTLE });
  await expect(page.getByTestId("leave-rules-checks-form").getByRole("checkbox")).not.toBeChecked();
  await toggle("leave-rules-medical-form", false);
  await toggle("leave-rules-medical-form", true);
  await toggle("leave-rules-checks-form", true);
  await picture(page, "settings");

  await page.goto("/people/leave/profiles");
  const create = page.getByTestId("employment-profile-create");
  await create.locator('input[name="name"]').fill(`E2E checked ${Date.now()}`);
  await create.getByRole("button", { name: "Add profile" }).click();
  await expect(page.getByTestId("policy-check")).toHaveAttribute("data-state", "NONE", { timeout: SETTLE });
  const activate = page.getByTestId("employment-profile-activate");
  await activate.getByLabel(/I have checked/).check();
  await activate.getByRole("button", { name: "Activate version 1" }).click();
  await expect(page.getByText(/Someone else has to check this draft before it is activated/).first()).toBeVisible({ timeout: SETTLE });
  await picture(page, "second-check");
  await toggle("leave-rules-checks-form", false);
});

test("sick leave asks privately about work: HR and the person see the answer, the officer does not", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  const day = week(24).from;
  await form.getByRole("button", { name: /vacation/i }).first().click();
  await expect(page.getByTestId("work-injury-question")).toHaveCount(0);
  await form.getByRole("button", { name: /sick/i }).first().click();
  await form.getByLabel("First day").fill(day);
  await form.getByLabel("Last day").fill(day);
  const next = form.getByRole("button", { name: "Continue" });
  await next.click();
  for (let i = 0; i < 6 && !(await form.getByRole("heading", { name: /check your request/i }).isVisible()); i += 1) {
    const question = page.getByTestId("work-injury-question");
    if (await question.isVisible()) {
      await question.getByRole("checkbox").check();
      await question.getByLabel("What happened (optional)").fill("Browser check injury");
      await picture(page, "injury-question");
    }
    await next.click();
    await page.waitForTimeout(500);
  }
  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL(/\/leave\/(?!new)[a-z0-9]{10,}/, { timeout: 60_000 });
  const card = page.getByTestId("work-injury-card");
  await expect(card).toContainText("Browser check injury", { timeout: SETTLE });
  const request = new URL(page.url()).pathname;

  if (OTHER) {
    await signIn(page, OTHER);
    await page.goto(request);
    // Wait for a page that has settled: one still loading hides everything.
    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible({ timeout: SETTLE });
    await page.waitForLoadState("networkidle");
    expect(await page.content()).not.toMatch(/Browser check injury|work injury/i);
  }

  await signIn(page);
  await page.goto("/people/leave/sick-cases");
  await expect(page.getByTestId("open-work-injuries").locator(`a[href="${request}"]`)).toBeVisible({ timeout: SETTLE });
  await page.goto(request);
  await card.getByRole("textbox").fill("Browser check answer");
  await card.getByRole("button", { name: "Not work related" }).click();
  await expect(card).toContainText("Not work related", { timeout: SETTLE });
  await expect(card.getByRole("button", { name: "Decide again" })).toBeVisible({ timeout: SETTLE });
  await picture(page, "injury-decided");
  expect((await page.request.get("/people/leave/exceptions/none/file")).status()).toBe(404);

  await signIn(page, EMPLOYEE);
  await page.goto(request);
  await expect(card).toContainText("Browser check answer", { timeout: SETTLE });
  await page.getByText("Withdraw request").first().click();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByText(/Withdrawn/).first()).toBeVisible({ timeout: SETTLE });
});
