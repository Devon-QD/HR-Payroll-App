import { expect, test } from "playwright/test";

/** Settings → Updates on STAGING: the button gives a clear answer. Staging has no internet, so "can't reach GitHub" is the expected one. Read-only. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

test("Settings → Updates checks GitHub when asked, and never claims to be up to date when it can't", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/settings/updates");
  const result = page.getByTestId("update-result");
  await expect(result).toHaveAttribute("data-status", "none", { timeout: 20_000 });
  await page.getByTestId("check-for-updates").click();
  await expect(result).toHaveAttribute("data-status", "unknown", { timeout: 30_000 });
  await expect(result).toContainText("Couldn't reach GitHub");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/settings-updates.png` });
});

test("the update's progress address answers administrators only", async ({ page, request }) => {
  const stranger = await request.get("/api/app-update/status", { maxRedirects: 0 });
  expect(stranger.status()).not.toBe(200);
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  const answer = await page.request.get("/api/app-update/status");
  expect(answer.status()).toBe(200);
  expect((await answer.json()).version).toMatch(/^v\d+\.\d+\.\d+$/);
});
