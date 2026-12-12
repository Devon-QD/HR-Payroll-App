import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Settings → Deleting records on STAGING: the admin switches deleting off
 * (audit), the setting holds, and switches it back on (testing). Leaves it on.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  return page;
}

test("the admin switches deleting off for audit and back on", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings/security");
  const toggle = page.getByTestId("record-deletion-toggle");
  await expect(toggle).toBeChecked({ timeout: SETTLE });
  await toggle.uncheck();
  await page.getByTestId("record-deletion-form").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Deleting is off/).first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.getByTestId("record-deletion-toggle")).not.toBeChecked();
  await page.getByTestId("record-deletion-toggle").check();
  await page.getByTestId("record-deletion-form").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Deleting is on/).first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.getByTestId("record-deletion-toggle")).toBeChecked();
});
