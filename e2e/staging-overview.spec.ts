import { expect, test } from "playwright/test";

/**
 * Reports → Organisation overview on STAGING: totals for the GM and the
 * printable Board pack; the employee can't open it.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(page: import("playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("the overview shows organisation totals and a Board pack print button", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/reports");
  await page.getByTestId("overview-link").first().click();
  await page.waitForURL(/\/reports\/overview$/);
  const overview = page.getByTestId("organisation-overview").filter({ visible: true }).first();
  await expect(overview).toContainText("Staff");
  await expect(overview.getByTestId("overview-tile").first()).toBeVisible();
  await expect(overview.getByRole("button", { name: "Print Board pack" })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/organisation-overview.png`, fullPage: true });
});

test("an employee can't open the overview", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  // Reports streams a loading screen first, so the not-found page arrives
  // with status 200: check that nothing of the overview is shown.
  await page.goto("/reports/overview");
  await expect(page.getByText(/not found|could not be found|doesn.t exist/i).first()).toBeVisible();
  await expect(page.getByTestId("organisation-overview")).toHaveCount(0);
  await expect(page.getByText("Print Board pack")).toHaveCount(0);
});

test("System health opens for an administrator", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/administration/health");
  const health = page.getByTestId("system-health").filter({ visible: true }).first();
  await expect(health).toBeVisible();
  await expect(health).toContainText(/All good|Problem|No recent check|No checks yet/);
});

test("Guides show the employee their own section only", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  await page.goto("/guides");
  const guides = page.getByTestId("guides").filter({ visible: true }).first();
  await expect(guides).toContainText("Update your details");
  await expect(guides).not.toContainText("For HR");
});

test("the Roles and Users addresses open their tabs on Users and Roles (v0.84.0)", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/administration/access/roles");
  await expect(page).toHaveURL(/\/administration\/access\?tab=roles/);
  await expect(page.getByRole("tab", { name: /Roles/, selected: true }).first()).toBeVisible();
  await page.goto("/administration/access/users");
  await expect(page).toHaveURL(/\/administration\/access$/);
  await expect(page.getByRole("tab", { name: /Users/, selected: true }).first()).toBeVisible();
});
