import { expect, test } from "playwright/test";

/**
 * Organisation logo on STAGING: a transparent PNG shows as uploaded in the
 * sidebar (no white tile, see-through background); the "white tile" switch
 * puts it on a tile. Staging data only (staging is refreshed each run).
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;
// 1×1 fully transparent PNG.
const TRANSPARENT_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

test("a transparent PNG logo shows without a tile; the white tile is optional", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });

  await page.goto("/administration/appearance");
  const form = page.getByTestId("org-logo-form").filter({ visible: true }).first();
  await expect(form).toBeVisible({ timeout: SETTLE });
  await form.getByLabel("Logo file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: TRANSPARENT_PNG });
  await form.getByRole("button", { name: /Upload logo|Replace logo/ }).click();
  await expect(page.getByText("Logo saved.").first()).toBeVisible({ timeout: SETTLE });

  // Make sure the switch starts off (as uploaded).
  await page.reload();
  const toggle = page.getByTestId("logo-tile-toggle").filter({ visible: true }).first();
  if (await toggle.isChecked()) {
    await toggle.uncheck();
    await page.getByTestId("org-logo-form").getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("The logo shows as uploaded.").first()).toBeVisible({ timeout: SETTLE });
    await page.reload();
  }

  const logo = page.getByTestId("org-logo").filter({ visible: true }).first();
  await expect(logo).toBeVisible({ timeout: SETTLE });
  await expect(logo).toHaveClass(/nx-sidebar-logo/);
  await expect(logo).not.toHaveClass(/nx-sidebar-mark--tile/);
  expect(await logo.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/logo-transparent.png` });

  // The white tile is opt-in.
  await page.getByTestId("logo-tile-toggle").filter({ visible: true }).first().check();
  await page.getByTestId("org-logo-form").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("The logo shows on a white tile.").first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.getByTestId("org-logo").filter({ visible: true }).first()).toHaveClass(/nx-sidebar-mark--tile/);
});
