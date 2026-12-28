import { expect, type Browser } from "playwright/test";

const SETTLE = 30_000;

/**
 * Settings → Leave → Leave rules: when sick leave can be entered. Normally
 * only once the day has passed; specs that hold days far ahead with sick
 * leave open it first and put it back after.
 */
export async function setSickLeaveEntry(browser: Browser, entry: "AFTER_DAY" | "FROM_DAY" | "ANY_TIME") {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: process.env.PLAYWRIGHT_BASE_URL });
  try {
    const page = await context.newPage();
    await page.goto("/login");
    await page.locator('input[type="email"], input[name="email"]').first().fill(process.env.E2E_ADMIN_EMAIL ?? "");
    await page.locator('input[type="password"]').first().fill(process.env.E2E_PASSWORD ?? "");
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
    await page.goto("/people/leave/rules");
    const form = page.getByTestId("leave-rules-sick-form");
    await form.locator(`input[value="${entry}"]`).check();
    await form.getByRole("button", { name: "Save sick leave rule" }).click();
    await expect(page.getByText("Leave rules saved.").first()).toBeVisible({ timeout: SETTLE });
  } finally {
    await context.close();
  }
}
