import { expect, test, type Page } from "playwright/test";

/**
 * My Profile tabs on STAGING: no Gratuity tab, Appraisals only once HR has
 * started one, Job description last; the old Gratuity link goes to
 * Contracts. Read-only.
 */
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(EMPLOYEE);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("My Profile: no Gratuity, Job description last, Appraisals hidden without one", async ({ page }) => {
  await signIn(page);
  await page.goto("/me");
  const nav = page.locator("nav.nx-record-tabs").filter({ visible: true }).first();
  await expect(nav).toBeVisible({ timeout: 30_000 });
  const labels = (await nav.getByRole("link").allInnerTexts()).map((text) => text.trim()).filter(Boolean);
  expect(labels).not.toContain("Gratuity");
  expect(labels.at(-1)).toBe("Job description");
  await expect(nav.getByRole("button", { name: /more/i })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/me-tabs.png` });

  // Appraisals shows only when the page itself has something to show.
  const hasAppraisalsTab = labels.includes("Appraisals");
  await page.goto("/me/appraisals");
  if (hasAppraisalsTab) await expect(page).toHaveURL(/\/me\/appraisals/);
  else await expect(page).toHaveURL(/\/me$/);

  await page.goto("/me/gratuity");
  await expect(page).toHaveURL(/\/me\/contracts/);
});
