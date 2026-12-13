import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Sign-in page on STAGING. Minimal is the only layout (owner, 13 Dec 2026),
 * whatever was chosen earlier: desktop and phone, light and dark, the
 * forgotten-password page, no sideways scrolling, and screenshots. Settings
 * offers no layout or sign-in background, and keeps the Home header image.
 *
 * Staging sometimes renders the backdrop twice while warming up, so the
 * backdrop is always looked up as `.filter({ visible: true }).first()`.
 */
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const LAYOUT = "gradient";
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true });
test.describe.configure({ mode: "serial" });

const shot = (page: Page, name: string) =>
  SHOTS ? page.screenshot({ path: `${SHOTS}/login-${name}.png`, fullPage: true }) : Promise.resolve();

const visible = (page: Page, testId: string) => page.getByTestId(testId).filter({ visible: true }).first();

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

/** A signed-out browser, optionally with the dark colour scheme cookie. */
async function signedOut(browser: Browser, viewport: { width: number; height: number }, dark = false) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport });
  if (dark) {
    const base = process.env.PLAYWRIGHT_BASE_URL!;
    await context.addCookies([{ name: "nx-color-scheme", value: "dark", url: base }]);
  }
  return context;
}

async function expectNoSidewaysScroll(page: Page) {
  const size = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    tall: document.documentElement.scrollHeight > window.innerHeight,
    gutter: window.innerWidth - document.documentElement.clientWidth,
  }));
  expect(size.overflow).toBeLessThanOrEqual(1);
  // No empty scrollbar strip at the right edge when nothing scrolls.
  if (!size.tall) expect(size.gutter).toBe(0);
}

/** Average channel 0–255 of a computed colour: rgb(…) or color(srgb 0–1 …). */
function brightness(colour: string): number {
  const [r, g, b] = (colour.match(/\d+(\.\d+)?/g) ?? []).map(Number);
  const scale = colour.startsWith("color(") ? 255 : 1;
  return ((r + g + b) / 3) * scale;
}

let admin: Page;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: DESKTOP });
  admin = await context.newPage();
  await signIn(admin);
});

test.afterAll(async () => {
  await admin?.context().close();
});

test("the image route is public", async ({ page }) => {
  // 200 with an image, or 404 when none is set.
  const response = await page.request.get("/login-backdrop");
  expect([200, 404]).toContain(response.status());
});

test("Settings offers no sign-in layout or background, and keeps the Home header image", async () => {
  await admin.goto("/administration/appearance");
  await expect(visible(admin, "home-image-form")).toBeVisible({ timeout: SETTLE });
  await expect(admin.getByTestId("login-layout-form")).toHaveCount(0);
  await expect(admin.getByTestId("backdrop-place-signIn")).toHaveCount(0);
  for (const gone of ["Sign-in layout", "Full background", "Split"]) await expect(admin.getByText(gone, { exact: true })).toHaveCount(0);
  await shot(admin, "settings");
});

test("Minimal: desktop, phone, dark, and the password pages", async ({ browser }) => {
  // Desktop, light.
  const desktop = await signedOut(browser, DESKTOP);
  const page = await desktop.newPage();
  await page.goto("/login");
  await expect(visible(page, "login-layout")).toHaveAttribute("data-layout", LAYOUT);
  const backdrop = visible(page, "login-backdrop");
  await expect(backdrop).toBeVisible();
  await expect(backdrop).toHaveAttribute("data-kind", "gradient");
  await expect(page.getByText("Welcome back")).toHaveCount(0);
  // The brand sits centred above the fields. The heading is visible and names the organisation when one is set.
  await expect(page.getByRole("heading", { name: /^Sign in/ })).toBeVisible();
  await expect(page.getByText("Use your email or user name.")).toHaveCount(0);
  const brand = page.getByTestId("sign-in-brand").filter({ visible: true }).first();
  await expect(brand).toBeVisible();
  const brandBox = (await brand.boundingBox())!;
  const fieldBox = (await page.locator('input[name="email"]').filter({ visible: true }).first().boundingBox())!;
  expect(brandBox.y + brandBox.height).toBeLessThanOrEqual(fieldBox.y);
  // Centred over the fields (within a few pixels).
  expect(Math.abs(brandBox.x + brandBox.width / 2 - (fieldBox.x + fieldBox.width / 2))).toBeLessThan(6);
  await expect(page.locator('input[type="password"]')).toBeVisible();
  await expect(page.locator('input[name="email"]')).toBeFocused();
  // The form floats on a card in the middle of the screen.
  const card = await visible(page, "login-card").boundingBox();
  expect(card).not.toBeNull();
  expect(Math.abs(card!.x + card!.width / 2 - DESKTOP.width / 2)).toBeLessThan(40);
  // Keyboard: Tab from the email reaches the forgotten-password link, then the password.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Forgot password?" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator('input[type="password"]')).toBeFocused();
  await expectNoSidewaysScroll(page);
  await shot(page, "minimal-desktop");

  // The forgotten-password page uses the same layout.
  await page.goto("/login/forgot");
  await expect(visible(page, "login-layout")).toHaveAttribute("data-layout", LAYOUT);
  await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
  await expectNoSidewaysScroll(page);
  await shot(page, "minimal-forgot-desktop");
  await desktop.close();

  // Phone, light.
  const phone = await signedOut(browser, PHONE);
  const small = await phone.newPage();
  await small.goto("/login");
  await expect(visible(small, "login-layout")).toHaveAttribute("data-layout", LAYOUT);
  await expect(small.locator('input[type="password"]')).toBeInViewport();
  const phoneCard = await visible(small, "login-card").boundingBox();
  expect(phoneCard!.x).toBeGreaterThanOrEqual(0);
  expect(phoneCard!.x + phoneCard!.width).toBeLessThanOrEqual(PHONE.width);
  await expectNoSidewaysScroll(small);
  await shot(small, "minimal-phone");
  await phone.close();

  // Dark mode (the colour scheme cookie a signed-in person may have left).
  for (const viewport of [DESKTOP, PHONE]) {
    const dark = await signedOut(browser, viewport, true);
    const night = await dark.newPage();
    await night.goto("/login");
    await expect(night.locator("html")).toHaveClass(/\bdark\b/);
    await expect(visible(night, "login-layout")).toHaveAttribute("data-layout", LAYOUT);
    // The label reads light on the dark card, not black on dark grey.
    const label = night.locator('label[for="email"]');
    const colour = await label.evaluate((el) => getComputedStyle(el).color);
    expect(brightness(colour)).toBeGreaterThan(150);
    // The accent (link) is the lighter dark-mode one, not the light-mode colour.
    const link = await night.getByRole("link", { name: "Forgot password?" }).evaluate((el) => getComputedStyle(el).color);
    expect(brightness(link)).toBeGreaterThan(140);
    await expectNoSidewaysScroll(night);
    await shot(night, `minimal-${viewport === PHONE ? "phone" : "desktop"}-dark`);
    await dark.close();
  }
});

/** Set the Home header image switch and check it is still so after a reload. Returns what it was. */
async function setHomeImage(page: Page, on: boolean): Promise<boolean> {
  await page.goto("/administration/appearance");
  const toggle = visible(page, "backdrop-place-home");
  await expect(toggle).toBeEnabled({ timeout: SETTLE });
  const was = await toggle.isChecked();
  if (was !== on) {
    await toggle.click();
    await expect(page.getByText(`turned ${on ? "on" : "off"}.`).first()).toBeVisible({ timeout: SETTLE });
  }
  await page.reload();
  await expect(visible(page, "backdrop-place-home")).toBeChecked({ checked: on, timeout: SETTLE });
  return was;
}

test("the Home header image has its own switch, and turning it off keeps the image", async () => {
  const hasImage = (await admin.request.get("/login-backdrop")).status() === 200;
  const homePhoto = async (count: number) => {
    await admin.goto("/");
    await expect(admin.locator(".nx-spot-band").filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });
    await expect(admin.locator(".nx-spot-photo").filter({ visible: true })).toHaveCount(count);
  };
  const was = await setHomeImage(admin, false);
  await homePhoto(0);
  await setHomeImage(admin, true);
  await homePhoto(hasImage ? 1 : 0);
  await setHomeImage(admin, was);
});
