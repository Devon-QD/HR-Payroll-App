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
});

test("saved backups: one list with download and restore; restore a saved backup, then cancel", async ({ browser }) => {
  const admin = await signIn(browser, ADMIN);
  await admin.goto("/settings/backups");
  const saved = admin.getByTestId("saved-backups");
  test.skip(!(await saved.count()), "no backup folder on this staging (or the e2e admin is not a system administrator)");
  await expect(saved).toBeVisible({ timeout: SETTLE });
  // The old separate "Download a backup" section is gone.
  await expect(admin.getByRole("heading", { name: "Download a backup" })).toHaveCount(0);
  if (await admin.getByTestId("restore-verify").count()) return; // MFA on: actions wait for a code.
  if (await admin.getByTestId("restore-cancel").count()) {
    await admin.getByTestId("restore-cancel").click();
    await expect(admin.getByTestId("restore-cancel")).toHaveCount(0, { timeout: SETTLE });
  }

  // refresh-staging.sh's dummy bundle.
  const row = saved.getByTestId("saved-backup").filter({ hasText: "Daily" }).first();
  await expect(row.getByTestId("backup-download")).toBeVisible();
  const download = await admin.request.get(await row.getByTestId("backup-download").getAttribute("href") ?? "", { maxRedirects: 0 });
  expect(download.status()).toBe(200);

  await row.getByTestId("saved-backup-restore").click();
  const form = saved.getByTestId("restore-form");
  await expect(form).toBeVisible();
  const name = (await admin.locator('label[for="restoreConfirmation"] span').textContent())?.trim() ?? "";
  await admin.locator("#restorePassphrase").fill("not-the-real-passphrase");
  await admin.locator("#restoreConfirmation").fill(name);
  await form.getByTestId("restore-submit").click();
  const latest = admin.getByTestId("restore-latest");
  await expect(latest).toContainText("Waiting for the server", { timeout: SETTLE });
  // While it waits, no other restore can be started.
  await expect(saved.getByTestId("saved-backup-restore")).toHaveCount(0);
  if (SHOTS) await admin.screenshot({ path: `${SHOTS}/settings-backups-saved.png`, fullPage: true });
  await admin.getByTestId("restore-cancel").click();
  await expect(latest).toContainText("Cancelled before the server started", { timeout: SETTLE });
});

test("download shows the passphrase in its own window, hidden until asked for", async ({ browser }) => {
  const admin = await signIn(browser, ADMIN);
  await admin.goto("/settings/backups");
  const saved = admin.getByTestId("saved-backups");
  test.skip(!(await saved.count()), "no backup folder on this staging (or the e2e admin is not a system administrator)");
  if (await admin.getByTestId("restore-verify").count()) return; // MFA on: actions wait for a code.

  // refresh-staging.sh's dummy bundle; the download itself still starts.
  const row = saved.getByTestId("saved-backup").filter({ hasText: "Daily" }).first();
  const [file] = await Promise.all([admin.waitForEvent("download"), row.getByTestId("backup-download").click()]);
  expect(file.suggestedFilename()).toMatch(/^hr-payroll-.*\.tar\.gpg$/);
  const dialog = admin.getByTestId("backup-passphrase-dialog");
  await expect(dialog).toBeVisible({ timeout: SETTLE });
  await expect(dialog).toContainText("Your download has started");
  // refresh-staging.sh's stand-in passphrase, masked until Show is pressed.
  const value = dialog.getByTestId("backup-passphrase-value");
  await expect(value).not.toContainText("staging-stand-in", { timeout: SETTLE });
  await dialog.getByRole("button", { name: "Show passphrase" }).click();
  await expect(value).toHaveText("staging-stand-in-passphrase-not-real");
  await expect(dialog.getByTestId("backup-passphrase-copy")).toBeVisible();
  if (SHOTS) await admin.screenshot({ path: `${SHOTS}/settings-backups-passphrase.png` });
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toHaveCount(0);

  // On its own, for a restore.
  await saved.getByTestId("backup-passphrase-show").click();
  await expect(admin.getByTestId("backup-passphrase-dialog")).toContainText("open or restore a backup made by this server");
  await expect(admin.getByTestId("backup-passphrase-value")).toBeVisible({ timeout: SETTLE });
});

test("restore: upload a backup in pieces, confirm, then cancel before the server starts", async ({ browser }) => {
  const employee = await signIn(browser, EMPLOYEE);
  const refused = await employee.request.post("/settings/backups/restore/upload?offset=0", {
    headers: { "x-restore-upload": "1", "content-type": "application/octet-stream" },
    data: Buffer.from([0x8c, 0x0d]),
  });
  expect(refused.status()).toBe(404);

  const admin = await signIn(browser, ADMIN);
  await admin.goto("/settings/backups");
  const panel = admin.getByTestId("backup-restore");
  test.skip(!(await panel.count()), "the e2e admin is not a system administrator");
  await expect(panel).toBeVisible({ timeout: SETTLE });
  if (await admin.getByTestId("restore-verify").count()) {
    // Two-step verification is on for this admin: the form waits for a code.
    await expect(admin.getByTestId("restore-file")).toHaveCount(0);
    return;
  }
  if (await admin.getByTestId("restore-cancel").count()) {
    await admin.getByTestId("restore-cancel").click();
    await expect(admin.getByTestId("restore-cancel")).toHaveCount(0, { timeout: SETTLE });
  }

  // 9 MB: two pieces. Starts like a GPG bundle; the server never opens it here.
  const bundle = Buffer.concat([Buffer.from([0x8c, 0x0d, 0x04, 0x09]), Buffer.alloc(9 * 1024 * 1024, 7)]);
  await admin.getByTestId("restore-file").setInputFiles({ name: "hr-payroll-20261209T060000Z.tar.gpg", mimeType: "application/octet-stream", buffer: bundle });
  await expect(admin.getByTestId("restore-uploaded")).toBeVisible({ timeout: SETTLE });

  await admin.locator("#restorePassphrase").fill("not-the-real-passphrase");
  await admin.locator("#restoreConfirmation").fill("not the organisation");
  await admin.getByTestId("restore-submit").click();
  await expect(admin.getByText(/Type the organisation's name exactly/).first()).toBeVisible({ timeout: SETTLE });

  const name = (await admin.locator('label[for="restoreConfirmation"] span').textContent())?.trim() ?? "";
  await admin.locator("#restorePassphrase").fill("not-the-real-passphrase");
  await admin.locator("#restoreConfirmation").fill(name);
  await admin.getByTestId("restore-submit").click();
  const latest = admin.getByTestId("restore-latest");
  await expect(latest).toContainText("Waiting for the server", { timeout: SETTLE });
  if (SHOTS) await admin.screenshot({ path: `${SHOTS}/settings-backups-restore.png`, fullPage: true });

  // Staging runs no restore helper, so the request waits; withdraw it.
  await admin.getByTestId("restore-cancel").click();
  await expect(latest).toContainText("Cancelled before the server started", { timeout: SETTLE });
});
