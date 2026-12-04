import { expect, test, type Page } from "playwright/test";

/**
 * Forms keep what was typed when the server refuses a field (STAGING).
 *
 * React 19 resets every field after a `<form action>` submission that
 * returns, and a refused field still returns, so these forms used to come
 * back empty, with ticked boxes looking ticked but sending "off". Each check
 * submits one bad field and expects every other value and box to be as
 * typed. Nothing is saved: the server refuses both submissions.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

test("new leave type: a refused code keeps the other fields and the boxes", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/people/leave/types/new");
  const form = page.locator("form").filter({ has: page.locator("#code") }).first();
  await expect(form).toBeVisible({ timeout: SETTLE });

  // "X" is one character: refused by the server, not the browser.
  await form.locator("#code").fill("X");
  await form.locator("#name").fill("E2E keep values");
  await form.locator("#description").fill("Typed before the refusal.");
  await form.locator("#minimumNoticeDays").fill("3");
  await form.locator("#sortOrder").fill("77");
  const paid = form.locator('input[name="isPaid"]');
  const halfDay = form.locator('input[name="allowsHalfDay"]');
  const carry = form.locator('input[name="carryForwardAllowed"]');
  await expect(paid).toBeChecked(); // default on
  await paid.uncheck();
  await halfDay.check();
  await carry.check();

  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText(/Code must be 2/)).toBeVisible({ timeout: SETTLE });

  await expect(form.locator("#code")).toHaveValue("X");
  await expect(form.locator("#name")).toHaveValue("E2E keep values");
  await expect(form.locator("#description")).toHaveValue("Typed before the refusal.");
  await expect(form.locator("#minimumNoticeDays")).toHaveValue("3");
  await expect(form.locator("#sortOrder")).toHaveValue("77");
  await expect(paid).not.toBeChecked();
  await expect(halfDay).toBeChecked();
  await expect(carry).toBeChecked();
  // Still on the new page: nothing was created.
  await expect(page).toHaveURL(/\/people\/leave\/types\/new$/);
});

test("My Profile: a refused date of birth keeps the rest of the change", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  await page.goto("/me");
  const panel = page.getByTestId("my-details-changes").filter({ visible: true }).first();
  await expect(panel).toBeVisible({ timeout: SETTLE });

  // A waiting request blocks a new one: withdraw leftovers from other specs.
  for (let i = 0; i < 3; i += 1) {
    const withdraw = page.getByTestId("my-change-requests").filter({ visible: true }).first().getByRole("button", { name: "Withdraw" });
    if ((await withdraw.count()) === 0) break;
    await withdraw.first().click();
    await expect(page.getByText("Request withdrawn.")).toBeVisible();
    await page.reload();
  }

  await panel.getByRole("button", { name: "Change personal details" }).click();
  const personal = page.getByTestId("personal-change-form");
  await expect(personal).toBeVisible();
  await personal.locator("#middleName").fill("Keepme");
  await personal.locator("#address").fill("12 Typed Street, Port of Spain");
  await personal.locator("#personalNote").fill("Typed before the refusal.");
  await personal.locator("#idType").selectOption({ index: 1 });
  const idType = await personal.locator("#idType").inputValue();
  await personal.locator("#idNumber").fill("E2E123456");
  await personal.locator("#dateOfBirth").fill(`${new Date().getUTCFullYear() + 1}-01-01`);

  await personal.getByRole("button", { name: "Send to HR" }).click();
  await expect(personal.getByText("Date of birth cannot be in the future.")).toBeVisible({ timeout: SETTLE });

  await expect(personal.locator("#middleName")).toHaveValue("Keepme");
  await expect(personal.locator("#address")).toHaveValue("12 Typed Street, Port of Spain");
  await expect(personal.locator("#personalNote")).toHaveValue("Typed before the refusal.");
  await expect(personal.locator("#idType")).toHaveValue(idType);
  await expect(personal.locator("#idNumber")).toHaveValue("E2E123456");

  // Close without sending: nothing goes to HR.
  await page.keyboard.press("Escape");
  await expect(personal).toBeHidden();
  await expect(page.getByTestId("my-change-requests").filter({ visible: true }).first().getByRole("button", { name: "Withdraw" })).toHaveCount(0);
});
