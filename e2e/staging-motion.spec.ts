import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Animations setting on STAGING (5 Dec 2026). The browser here asks for
 * reduced motion, like a Windows PC with "Animation effects" off. The site
 * default is "Follow each device" (no animation here); "On for everyone"
 * animates even here; a person can turn animations off for themselves.
 * Puts the default (follow each device) back.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");

async function signIn(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  return page;
}

const reduced = (page: Page) => page.evaluate(() => document.documentElement.hasAttribute("data-reduce-motion"));
/** --motion-sidebar in ms (the build may write 260ms as .26s). */
const tokenMs = (page: Page) =>
  page.evaluate(() => {
    const raw = getComputedStyle(document.documentElement).getPropertyValue("--motion-sidebar").trim();
    const value = Number.parseFloat(raw);
    return Math.round(raw.endsWith("ms") ? value : value * 1000);
  });

test("animations follow the device by default; the site can force them on and each person can turn them off", async ({ browser }) => {
  const page = await signIn(browser);
  expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);

  await page.goto("/administration/appearance");
  await expect(page.getByTestId("motion-form")).toBeVisible({ timeout: SETTLE });
  // Start this copy from "on for everyone" (the default now follows the device).
  if (!(await page.getByTestId("motion-mode-on").isChecked())) {
    await page.getByTestId("motion-mode-on").check();
    await page.getByTestId("motion-save").click();
    await expect(page.getByText("Animations: on for everyone.").first()).toBeVisible({ timeout: SETTLE });
    await page.reload();
  }
  await expect(page.getByTestId("motion-mode-on")).toBeChecked({ timeout: SETTLE });
  expect(await reduced(page)).toBe(false);
  expect(await tokenMs(page)).toBe(260);

  // Follow each device: this browser asks for reduced motion, so none.
  await page.getByTestId("motion-mode-device").check();
  await page.getByTestId("motion-save").click();
  await expect(page.getByText("Animations: follow each device.").first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.getByTestId("motion-mode-device")).toBeChecked({ timeout: SETTLE });
  expect(await reduced(page)).toBe(true);
  expect(await tokenMs(page)).toBe(0);

  // Back to on for everyone.
  await page.getByTestId("motion-mode-on").check();
  await page.getByTestId("motion-save").click();
  await expect(page.getByText("Animations: on for everyone.").first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.getByTestId("motion-mode-on")).toBeChecked({ timeout: SETTLE });
  expect(await reduced(page)).toBe(false);

  // A person turns them off for themselves (account menu), and it sticks.
  await page.getByRole("button", { name: /^Account menu for/ }).filter({ visible: true }).first().click();
  await page.getByTestId("motion-off").click();
  expect(await reduced(page)).toBe(true);
  await page.keyboard.press("Escape");
  await page.reload();
  expect(await reduced(page)).toBe(true);
  await page.getByRole("button", { name: /^Account menu for/ }).filter({ visible: true }).first().click();
  await page.getByTestId("motion-default").click();
  expect(await reduced(page)).toBe(false);
  await page.keyboard.press("Escape");

  // Put the default back: follow each device.
  await page.goto("/administration/appearance");
  await page.getByTestId("motion-mode-device").check();
  await page.getByTestId("motion-save").click();
  await expect(page.getByText("Animations: follow each device.").first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  expect(await reduced(page)).toBe(true);
});
