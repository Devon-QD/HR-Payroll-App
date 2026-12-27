import { expect, test, type Page } from "playwright/test";

/**
 * Roles made simple (v0.268.0), on STAGING: ten explained roles, the old
 * ones folded away, and giving then removing a role. The employee ends with
 * the roles they began with.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;
// The staging copy scrubs "Administrator" out of names.
const OLD_ROLE = /^Super (Administrator|User)$/;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

test("the Roles tab explains ten roles and folds the old ones away", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/administration/access?tab=roles");
  const builtIn = page.locator("[data-role-code]").filter({ hasText: "Can do" });
  await expect(builtIn).toHaveCount(10, { timeout: SETTLE });
  await expect(page.locator('[data-role-code="SUPERVISOR"]').getByRole("link", { name: "Manager", exact: true })).toBeVisible();
  for (const code of ["DEPARTMENT_MANAGER", "SUPER_ADMINISTRATOR", "INTAKE_CLERK"]) {
    await expect(page.locator(`[data-role-code="${code}"]`)).toHaveCount(0);
  }
  const old = page.locator("details").filter({ hasText: /Old roles \(\d+\)/ });
  await expect(old.getByRole("link", { name: OLD_ROLE })).toBeHidden();
  await old.locator("summary").click();
  await expect(old.getByRole("link", { name: OLD_ROLE })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/simple-roles.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});

test("a role is explained, given, works, and is removed again", async ({ browser }) => {
  test.setTimeout(150_000);
  const admin = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
  await signIn(admin, ADMIN);
  await admin.goto("/administration/access");
  const row = admin.locator("tr").filter({ hasText: EMPLOYEE }).filter({ visible: true }).first();
  await expect(async () => {
    if (await row.isVisible()) await row.click();
    await admin.waitForURL(/\/administration\/access\/users\/[^/]+$/, { timeout: 5_000 });
  }).toPass({ timeout: SETTLE });
  const userHref = new URL(admin.url()).pathname;

  const form = admin.locator("form#assign-role").filter({ visible: true }).first();
  const role = form.getByLabel("Role", { exact: true });
  await expect(role.locator("option", { hasText: /Super (Administrator|User)|Department Head|Intake Clerk|Supervisor/ })).toHaveCount(0);
  await expect(async () => {
    await role.selectOption({ label: "Auditor" });
    await expect(form.getByText("Cannot do")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: SETTLE });
  await expect(form.getByText("Change or approve anything")).toBeVisible();
  await form.getByRole("button", { name: "Assign role" }).click();
  await expect(role.locator("option", { hasText: "Auditor" })).toHaveCount(0, { timeout: SETTLE });

  try {
    const staff = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
    await signIn(staff, EMPLOYEE);
    await staff.goto("/administration/access?tab=roles");
    await expect(staff.locator('[data-role-code="AUDITOR"]')).toBeVisible({ timeout: SETTLE });
    await staff.context().close();
  } finally {
    await admin.goto(`${userHref}/edit`);
    const held = admin.locator("tr").filter({ hasText: "Auditor" }).filter({ has: admin.getByRole("button", { name: "Revoke" }) });
    await held.getByRole("button", { name: "Revoke" }).click();
    await expect(held).toHaveCount(0, { timeout: SETTLE });
  }

  const after = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
  await signIn(after, EMPLOYEE);
  await after.goto("/administration/access?tab=roles");
  await after.waitForLoadState("networkidle");
  await expect(after.locator("[data-role-code]")).toHaveCount(0);
});
