import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Settings → Two-step verification on STAGING (owner, 5 Dec 2026): the
 * admin switches it off for the whole site, someone with an authenticator
 * app signs in with just the password, Account → Security says it is off;
 * switched back on, the same person is asked for a code again. Then puts
 * the switch back the way it found it: production has it off, and leaving it
 * on blocks every privileged staging account whose 7-day set-up grace (copied
 * from production) has run out, so later specs see "Page not found".
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const MFA_USER = process.env.E2E_MFA_USER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function submitPassword(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  return page;
}

async function signIn(browser: Browser, email: string): Promise<Page> {
  const page = await submitPassword(browser, email);
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  return page;
}

async function setSwitch(page: Page, on: boolean) {
  await page.goto("/settings/two-step-verification");
  const toggle = page.getByTestId("mfa-switch-toggle");
  await expect(toggle).toBeVisible({ timeout: SETTLE });
  if ((await toggle.isChecked()) === on) return;
  await toggle.setChecked(on);
  await page.getByTestId("mfa-switch-form").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(on ? /Two-step verification is on/ : /Two-step verification is off for everyone/).first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  if (on) await expect(page.getByTestId("mfa-switch-toggle")).toBeChecked({ timeout: SETTLE });
  else await expect(page.getByTestId("mfa-switch-toggle")).not.toBeChecked({ timeout: SETTLE });
}

test("two-step verification can be switched off for the whole site and back on", async ({ browser }) => {
  const admin = await signIn(browser, ADMIN);
  // Administrators reach the site-wide switch from their own Security page.
  await admin.goto("/account/security");
  await admin.getByTestId("mfa-site-switch-link").click();
  await admin.waitForURL(/\/settings\/two-step-verification/, { timeout: SETTLE });
  await expect(admin.getByTestId("mfa-switch-toggle")).toBeVisible({ timeout: SETTLE });
  const wasOn = await admin.getByTestId("mfa-switch-toggle").isChecked();
  try {
    await setSwitch(admin, false);
    await expect(admin.getByTestId("mfa-switch-off-warning")).toBeVisible();
    await admin.goto("/account/security");
    await expect(admin.getByTestId("mfa-off-notice")).toBeVisible({ timeout: SETTLE });

    if (MFA_USER) {
      const user = await signIn(browser, MFA_USER);
      expect(new URL(user.url()).pathname).not.toMatch(/^\/login/);
      console.log(`mfa-switch: ${MFA_USER} (has an authenticator) signed in with just the password while off`);
      await user.context().close();
    }
  } finally {
    await setSwitch(admin, true);
  }
  await admin.goto("/account/security");
  await expect(admin.getByRole("heading", { name: "Security" }).first()).toBeVisible({ timeout: SETTLE });
  await expect(admin.getByTestId("mfa-off-notice")).toHaveCount(0);

  if (MFA_USER) {
    const user = await submitPassword(browser, MFA_USER);
    await user.waitForURL(/\/login\/mfa/, { timeout: SETTLE });
    console.log(`mfa-switch: back on, ${MFA_USER} is asked for a code again`);
    await user.context().close();
  }
  if (!wasOn) await setSwitch(admin, false);
});
