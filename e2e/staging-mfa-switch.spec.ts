import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Settings → Two-step verification on STAGING (owner, 5 Dec 2026): the
 * admin switches it off for the whole site, someone with an authenticator
 * app signs in with just the password, Account → Security says it is off;
 * switched back on, the same person is asked for a code again, and nobody
 * switches it off again without one. So this runs last on its own: run-e2e.sh
 * switches it off in the staging database before and after, because leaving
 * it on blocks every privileged staging account whose 7-day set-up grace
 * (copied from production) has run out.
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
  await page.goto("/settings/security");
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

test("two-step verification: off lets people in with a password; once on, switching it off needs a fresh code", async ({ browser }) => {
  const admin = await signIn(browser, ADMIN);
  // Administrators reach the site-wide switch from their own Security page.
  await admin.goto("/account/security");
  await admin.getByTestId("mfa-site-switch-link").click();
  await admin.waitForURL(/\/settings\/security/, { timeout: SETTLE });
  await expect(admin.getByTestId("mfa-switch-toggle")).not.toBeChecked({ timeout: SETTLE });
  await expect(admin.getByTestId("mfa-switch-off-warning")).toBeVisible();
  await admin.goto("/account/security");
  await expect(admin.getByTestId("mfa-off-notice")).toBeVisible({ timeout: SETTLE });
  if (MFA_USER) {
    const user = await signIn(browser, MFA_USER);
    expect(new URL(user.url()).pathname).not.toMatch(/^\/login/);
    await user.context().close();
  }

  await setSwitch(admin, true);
  if (MFA_USER) {
    const user = await submitPassword(browser, MFA_USER);
    await user.waitForURL(/\/login\/mfa/, { timeout: SETTLE });
    await user.context().close();
  }

  // This session never gave a code, so it can't take the check away.
  await admin.goto("/settings/security");
  const toggle = admin.getByTestId("mfa-switch-toggle");
  if (await toggle.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await toggle.setChecked(false);
    await admin.getByTestId("mfa-switch-form").getByRole("button", { name: "Save" }).click();
    await expect(admin.getByText(/two-step verification\. Set up an authenticator|Confirm it's you first/).first()).toBeVisible({ timeout: SETTLE });
    await admin.reload();
    await expect(admin.getByTestId("mfa-switch-toggle")).toBeChecked({ timeout: SETTLE });
  }
});
