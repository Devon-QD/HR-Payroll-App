import { expect, test, type Page } from "playwright/test";

/**
 * Who did what on STAGING: a pay run names who created, approved and posted
 * it on every tab, and says which steps are still to come. Read only.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("a pay run names who created, approved and posted it on every tab", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll/runs");
  const link = page.locator('a[href^="/payroll/runs/c"]:visible').first();
  const href = (await link.getAttribute("href"))!.split(/[?#]/)[0]!.split("/").slice(0, 4).join("/");
  for (const tab of ["", "/paysheet", "/payslips", "/payments"]) {
    await page.goto(`${href}${tab}`);
    const trail = page.getByTestId("who-did-what").filter({ visible: true }).first();
    await expect(trail).toContainText("Created");
    await expect(trail).toContainText(/Approved|Not approved yet|Posted/);
    await expect(trail).toContainText(/Posted|Not posted yet/);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/who-did-what${tab.replace("/", "-") || "-overview"}.png`, fullPage: false });
  }
});
