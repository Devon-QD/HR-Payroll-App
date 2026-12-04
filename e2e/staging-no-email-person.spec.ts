import { expect, test, type Page } from "playwright/test";

/**
 * A person without an email, on STAGING (owner request, 4 Dec 2026):
 * HR enters them with no email, a second HR person approves; the record and
 * directory say they have no sign-in. HR then adds an email, which creates
 * their sign-in. Staging has no email set up, so the record explains the
 * temporary-password route; the administrator follows it and the new person
 * signs in and chooses their own password.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_PEOPLE_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !APPROVER || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const STAMP = Date.now().toString(36);
const LAST = `Noemail${STAMP}`;
const EMAIL = `person.${STAMP}@staging.invalid`;
const TEMP_PASSWORD = `Temp-${STAMP}-Aa9!`;
const OWN_PASSWORD = `Own-${STAMP}-Bb8!`;
let recordPath = "";

async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("HR enters a new person with no email", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/people/employees/new");
  const form = page.getByTestId("employee-form");
  await expect(form.locator('input[name="personalEmail"]')).not.toHaveAttribute("required", /.*/);
  await form.locator('input[name="firstName"]').fill("E2E");
  await form.locator('input[name="lastName"]').fill(LAST);
  await form.locator('input[name="hireDate"]').fill("2027-01-04");
  await form.getByRole("button", { name: "Submit for review" }).first().click();
  await page.waitForURL(/\/people\/drafts\?submitted=1/, { timeout: 30_000 });
  await expect(page.getByTestId("draft-row").filter({ hasText: LAST, visible: true }).first()).toBeVisible();
});

test("a second HR person approves; the record says there is no sign-in", async ({ page }) => {
  await signIn(page, APPROVER);
  await page.goto("/people/drafts");
  const row = page.getByTestId("draft-row").filter({ hasText: LAST, visible: true }).first();
  await row.getByRole("button", { name: "Approve and create" }).click();
  await page.waitForURL(/\/people\/employees\/[^/?#]+$/, { timeout: 30_000 });
  recordPath = new URL(page.url()).pathname;

  await expect(page.getByTestId("no-sign-in-note")).toContainText("No sign-in yet: add an email to give them access.");
  await expect(page.getByTestId("no-sign-in-badge")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/no-email-record.png`, fullPage: true });

  await page.goto(`/people?query=${encodeURIComponent(LAST)}`);
  const directoryRow = page.getByRole("row").filter({ hasText: LAST }).first();
  await expect(directoryRow.getByTestId("directory-no-sign-in")).toBeVisible();
});

test("HR adds the email later; the sign-in is created and the record says how to hand it over", async ({ page }) => {
  expect(recordPath).not.toBe("");
  await signIn(page, APPROVER);
  await page.goto(`${recordPath}/edit`);
  const form = page.getByTestId("employee-form");
  await form.locator('input[name="personalEmail"]').fill(EMAIL);
  await form.getByRole("button", { name: "Save" }).first().click();
  await page.waitForURL((url) => url.pathname === recordPath, { timeout: 30_000 });

  await expect(page.getByTestId("no-sign-in-note")).toHaveCount(0);
  await expect(page.getByTestId("no-sign-in-badge")).toHaveCount(0);
  const note = page.getByTestId("first-sign-in-note");
  await expect(note).toContainText("Sign-in created");
  // Staging has no email set up.
  await expect(note).toContainText("Email isn't set up yet");
  await expect(note).toContainText(EMAIL);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/no-email-sign-in-created.png`, fullPage: true });
});

test("the administrator sets a temporary password and the person signs in", async ({ page, browser }) => {
  await signIn(page, ADMIN);
  await page.goto(recordPath);
  await page.getByTestId("first-sign-in-note").getByRole("link", { name: "Administration → Access" }).click();
  await page.waitForURL(/\/administration\/access\/users\/[^/]+\/edit/, { timeout: 30_000 });
  await page.locator('input[name="newPassword"]').fill(TEMP_PASSWORD);
  await page.locator('input[name="confirmPassword"]').fill(TEMP_PASSWORD);
  await expect(page.locator('input[name="mustChangePassword"]')).toBeChecked();
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByText("Password updated. E2E must change it on next sign-in.").first()).toBeVisible();

  // The new person signs in with the temporary password and must choose their own.
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const person = await context.newPage();
  await signIn(person, EMAIL, TEMP_PASSWORD);
  await person.waitForURL(/\/account\/change-password/, { timeout: 30_000 });
  await person.locator('input[name="currentPassword"]').fill(TEMP_PASSWORD);
  await person.locator('input[name="newPassword"]').fill(OWN_PASSWORD);
  await person.locator('input[name="confirmPassword"]').fill(OWN_PASSWORD);
  await person.locator('button[type="submit"]').first().click();
  await person.waitForURL((url) => !url.pathname.startsWith("/account/change-password"), { timeout: 30_000 });
  expect(new URL(person.url()).pathname).not.toMatch(/^\/login/);
  await context.close();

  // Signed in once: the record no longer shows the hand-over note.
  await page.goto(recordPath);
  await expect(page.getByTestId("first-sign-in-note")).toHaveCount(0);
});
