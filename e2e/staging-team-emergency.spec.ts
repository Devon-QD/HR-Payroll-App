import { expect, test, type Page } from "playwright/test";

/**
 * Field tiers on STAGING: an employee's direct manager sees their emergency
 * contact on My Profile → Team (roadmap §2.2), nothing else personal.
 */
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const MANAGER = process.env.E2E_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !EMPLOYEE || !MANAGER || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const CONTACT = `Etoe Contact ${Date.now().toString(36)}`;
const SECOND_CONTACT = `Etoe Second ${Date.now().toString(36)}`;

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("the employee saves an emergency contact", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  await page.goto("/me");
  const panel = page.getByTestId("my-details-changes").filter({ visible: true }).first();
  await panel.getByRole("button", { name: "Edit contact details" }).click();
  const form = page.getByTestId("contact-details-form");
  await form.locator("#emergencyContactName").fill(CONTACT);
  await form.locator("#emergencyContactPhone").fill("+1 868 555 0100");
  // A second contact (several per person).
  const rows = form.getByTestId("emergency-contact-row");
  if ((await rows.count()) < 2) await form.getByRole("button", { name: "Add another contact" }).click();
  await rows.nth(1).getByLabel("Name").fill(SECOND_CONTACT);
  await rows.nth(1).getByLabel("Phone").fill("+1 868 555 0101");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Contact details saved|Nothing to change/)).toBeVisible();
});

test("their manager sees it under Team", async ({ page }) => {
  await signIn(page, MANAGER);
  await page.goto("/me/team");
  const contact = page.getByTestId("team-emergency-contact").filter({ hasText: CONTACT, visible: true }).first();
  await expect(contact).toBeVisible();
  await expect(contact).toContainText("868 555 0100");
  const second = page.getByTestId("team-emergency-contact").filter({ hasText: SECOND_CONTACT, visible: true }).first();
  await expect(second).toContainText("868 555 0101");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/team-emergency-contacts.png`, fullPage: true });
});
