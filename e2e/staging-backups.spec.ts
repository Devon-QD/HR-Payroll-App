import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Settings → Backups on STAGING: the admin turns on a network folder, saves
 * (the password is never shown back), asks for a test, and sees it waiting
 * for the server; an employee can't open the page. Staging has no real NAS,
 * so the test row only waits (the server's poller is not run by this spec).
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });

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

test("the admin sets a network folder, saves and asks for a test", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings");
  await page.getByRole("link", { name: /Backups/ }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/settings\/backups$/, { timeout: SETTLE });
  const form = page.getByTestId("backup-settings-form");
  await expect(form).toBeVisible({ timeout: SETTLE });

  const network = form.getByTestId("backup-network-toggle");
  if (!(await network.isChecked())) await network.check();
  // A bad path is refused with a plain hint.
  await form.locator("#networkPath").fill("backups");
  await form.locator("#username").fill("e2e-backup");
  await form.locator("#password").fill("not-a-real-password");
  await page.getByTestId("backup-save").click();
  await expect(form.getByText(/Write it like/)).toBeVisible({ timeout: SETTLE });
  // A refused field keeps everything typed.
  await expect(network).toBeChecked();
  await expect(form.locator("#username")).toHaveValue("e2e-backup");
  await expect(form.locator("#password")).toHaveValue("not-a-real-password");

  await form.locator("#networkPath").fill("\\\\e2e-nas.invalid\\backups");
  await page.getByTestId("backup-save").click();
  await expect(page.getByText("Saved.", { exact: false }).first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.getByTestId("backup-network-toggle")).toBeChecked();
  await expect(page.locator("#networkPath")).toHaveValue("\\\\e2e-nas.invalid\\backups");
  await expect(page.locator("#password")).toHaveValue("");
  await expect(page.getByText("Saved. Leave empty to keep it.")).toBeVisible();

  const test = page.getByTestId("backup-test");
  if (await test.isEnabled()) {
    await test.click();
    await expect(page.getByTestId("backup-pending")).toBeVisible({ timeout: SETTLE });
  }
  await expect(page.getByTestId("backup-now")).toBeDisabled();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/settings-backups.png`, fullPage: true });
});

test("an employee can't open the backup settings", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await page.goto("/settings/backups");
  await expect(page.getByTestId("backups")).toHaveCount(0);
});

test("backup downloads are for system administrators only", async ({ browser }) => {
  const name = "hr-payroll-20261209T060000Z.tar.gpg";
  const employee = await signIn(browser, EMPLOYEE);
  const refused = await employee.request.get(`/settings/backups/download/${name}`, { maxRedirects: 0 });
  expect(refused.status()).toBe(404);
  // Names outside the backup script's pattern are never looked up.
  const admin = await signIn(browser, ADMIN);
  const traversal = await admin.request.get(`/settings/backups/download/${encodeURIComponent("../../etc/passwd")}`, { maxRedirects: 0 });
  expect([303, 404]).toContain(traversal.status());
  await admin.goto("/settings/backups");
  // Staging has no backup folder mounted: system administrators see why.
  const downloads = admin.getByTestId("backup-downloads");
  if (await downloads.count()) {
    await expect(admin.getByTestId("backup-downloads-unavailable")).toBeVisible({ timeout: SETTLE });
  }
});
