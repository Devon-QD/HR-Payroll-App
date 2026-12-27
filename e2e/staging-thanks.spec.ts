import { expect, test, type Page } from "playwright/test";

/**
 * Thank-you notes and the switch for small celebrations, on STAGING. The
 * admin thanks the test employee, who shows it, stops showing it, and
 * deletes it; both switches end as they began.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_NAME = process.env.E2E_EMPLOYEE_NAME ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;
const NOTE = `Thank you for covering the front desk (${Date.now().toString(36)})`;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !EMPLOYEE_NAME || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/thanks-${name}.png`, fullPage: true });
};

test("someone writes a private note to a person they find by name", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/me/thanks");
  const form = page.getByTestId("say-thanks");
  const person = form.getByRole("list", { name: "People found" }).getByRole("button").filter({ hasText: EMPLOYEE_NAME }).first();
  // The page may still be hydrating: type until the name is found.
  await expect(async () => {
    await form.getByLabel("Who do you want to thank?").fill("");
    await form.getByLabel("Who do you want to thank?").fill(EMPLOYEE_NAME);
    await expect(person).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: SETTLE });
  await person.click();
  await expect(form.getByRole("button", { name: "Send thanks" })).toBeDisabled();
  await form.getByLabel("Your note").fill(NOTE);
  await shot(page, "write");
  await form.getByRole("button", { name: "Send thanks" }).click();
  await expect(page.getByTestId("thanks-sent")).toContainText(NOTE, { timeout: SETTLE });
});

test("the receiver decides who sees it", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, EMPLOYEE);
  await page.goto("/me");
  const card = page.getByTestId("my-moments");
  await expect(card).toContainText(NOTE, { timeout: SETTLE });
  await expect(card).toContainText("Only you see this");
  await expect(card).toBeVisible({ timeout: SETTLE });
  await shot(page, "received");

  await page.goto("/me/thanks");
  const row = page.getByTestId("thanks-received").getByRole("listitem").filter({ hasText: NOTE });
  await row.getByRole("button", { name: /^Show my department/ }).click();
  await expect(row).toContainText("Your department can see this", { timeout: SETTLE });
  await row.getByRole("button", { name: /^Stop showing/ }).click();
  await expect(row).not.toContainText("Your department can see this", { timeout: SETTLE });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await shot(page, "page-phone");

  // Their own switch: the note leaves My Profile, and stays on this page.
  const mine = page.getByRole("checkbox", { name: /Show small celebrations/ });
  await mine.click();
  await expect(mine).not.toBeChecked({ timeout: SETTLE });
  await page.goto("/me");
  await expect(page.getByTestId("my-today")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("my-moments")).toHaveCount(0);
  await page.goto("/me/thanks");
  await mine.click();
  await expect(mine).toBeChecked({ timeout: SETTLE });

  await row.getByRole("button", { name: /^Delete/ }).click();
  await expect(row).toHaveCount(0, { timeout: SETTLE });
});

test("the organisation can turn it all off", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, ADMIN);
  const set = async (on: boolean) => {
    await page.goto("/administration/appearance");
    const form = page.getByTestId("celebrations-form");
    const box = form.getByRole("checkbox");
    await expect(async () => {
      await box.setChecked(on);
      await expect(form.getByRole("button", { name: "Save" })).toBeEnabled({ timeout: 1_000 });
    }).toPass({ timeout: SETTLE });
    await form.scrollIntoViewIfNeeded();
    if (!on) await shot(page, "organisation-switch");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(`Small celebrations and thanks are ${on ? "on" : "off"}.`).first()).toBeVisible({ timeout: SETTLE });
  };
  await set(false);
  try {
    await page.goto("/me/thanks");
    await expect(page.getByText("Thanks are turned off in your organisation.")).toBeVisible({ timeout: SETTLE });
    await expect(page.getByTestId("say-thanks")).toHaveCount(0);
  } finally {
    await set(true);
  }
});
