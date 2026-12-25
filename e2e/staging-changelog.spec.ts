import { expect, test } from "playwright/test";

/** Settings → What's new on STAGING: listed from Settings, newest first, the running version marked. Read-only. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

test("Settings → What's new lists the versions, newest first, with the running one marked", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/settings");
  await page.getByRole("link", { name: /What's new/ }).first().click();
  await page.waitForURL(/\/whats-new$/);
  const entries = page.getByTestId("changelog-entry");
  await expect(entries.first()).toBeVisible({ timeout: 20_000 });
  await expect(entries).toHaveCount(20);
  await page.getByRole("button", { name: "Show 20 older versions" }).click();
  await expect(entries).toHaveCount(40, { timeout: 20_000 });
  const health = (await (await page.request.get("/api/health")).json()) as { build?: { version?: string } };
  const running = health.build?.version;
  if (running) {
    await expect(page.locator(`[id="v${running}"]`)).toContainText("Current version");
    await expect(entries.first()).toHaveAttribute("id", `v${running}`);
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/settings-changelog.png`, fullPage: false });
});
