import { expect, test } from "playwright/test";

/**
 * Sign-in page on STAGING: split layout with the backdrop panel (the
 * illustration, or the organisation's image), the form, and the image
 * route reachable while signed out. Read-only.
 */
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? ""), "staging only");
test.use({ ignoreHTTPSErrors: true });

test("desktop: backdrop beside the form", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/login");
  const backdrop = page.getByTestId("login-backdrop");
  await expect(backdrop).toBeVisible();
  const kind = await backdrop.getAttribute("data-kind");
  if (kind === "illustration") await expect(page.getByTestId("login-illustration")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.locator('input[type="password"]')).toBeVisible();
  // The image route is public: 200 with an image, or 404 when none is set.
  const response = await page.request.get("/login-backdrop");
  expect([200, 404]).toContain(response.status());
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/login-desktop.png` });
});

test("phone: backdrop is a short banner, no sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  const box = await page.getByTestId("login-backdrop").boundingBox();
  expect(box?.height ?? 0).toBeLessThan(260);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/login-phone.png` });
});
