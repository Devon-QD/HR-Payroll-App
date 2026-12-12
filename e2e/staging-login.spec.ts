import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Sign-in page on STAGING, in each layout from Settings → Appearance →
 * Sign-in layout: Split (default), Full background, Minimal. For each one:
 * desktop and phone, light and dark, the forgotten-password page in the
 * same layout, no sideways scrolling, and screenshots. The admin picks each
 * layout through the Settings form (with its live preview), and the layout
 * the run found is put back at the end. Staging test data only: the
 * setting row and its audit lines.
 *
 * Staging sometimes renders the backdrop twice while warming up, so the
 * backdrop is always looked up as `.filter({ visible: true }).first()`.
 */
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const LAYOUTS = ["split", "backdrop", "gradient"] as const;
type Layout = (typeof LAYOUTS)[number];
const NAMES: Record<Layout, string> = { split: "Split", backdrop: "Full background", gradient: "Minimal" };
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

/** Pick a layout in Settings → Appearance: the preview follows before saving, then save. */
async function chooseLayout(page: Page, layout: Layout) {
  await page.goto("/administration/appearance");
  const form = page.getByTestId("login-layout-form");
  await expect(form).toBeVisible({ timeout: SETTLE });
  const option = form.getByTestId(`login-layout-option-${layout}`);
  await option.locator('input[type="radio"]').check();
  await expect(form.getByTestId("login-layout-preview")).toHaveAttribute("data-layout", layout);
  const save = form.getByRole("button", { name: "Save layout" });
  if (await save.isEnabled()) await save.click();
  await expect(option).toContainText("(in use)", { timeout: SETTLE });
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

let original: Layout = "split";
let admin: Page;

test.beforeAll(async ({ browser }) => {
  const look = await browser.newContext({ ignoreHTTPSErrors: true, viewport: DESKTOP });
  const page = await look.newPage();
  await page.goto("/login");
  const found = await visible(page, "login-layout").getAttribute("data-layout");
  original = (LAYOUTS as readonly string[]).includes(found ?? "") ? (found as Layout) : "split";
  await look.close();
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: DESKTOP });
  admin = await context.newPage();
  await signIn(admin);
});

test.afterAll(async () => {
  if (admin) {
    await chooseLayout(admin, original);
    await admin.context().close();
  }
});

test("the image route is public", async ({ page }) => {
  // 200 with an image, or 404 when none is set.
  const response = await page.request.get("/login-backdrop");
  expect([200, 404]).toContain(response.status());
});

test("Settings shows a live preview of every layout", async () => {
  await admin.goto("/administration/appearance");
  const form = admin.getByTestId("login-layout-form");
  await expect(form).toBeVisible({ timeout: SETTLE });
  for (const layout of LAYOUTS) {
    await expect(form.getByTestId(`login-layout-option-${layout}`)).toContainText(NAMES[layout]);
    await form.getByTestId(`login-layout-option-${layout}`).locator('input[type="radio"]').check();
    await expect(form.getByTestId("login-layout-preview")).toHaveAttribute("data-layout", layout);
  }
  // Staging copies the live choice, so pick one that is not the saved one.
  const unsaved = LAYOUTS.find((layout) => layout !== original)!;
  await form.getByTestId(`login-layout-option-${unsaved}`).locator('input[type="radio"]').check();
  await expect(form.getByTestId("login-layout-preview")).toContainText("not saved yet");
  if (SHOTS) await form.screenshot({ path: `${SHOTS}/login-settings-preview.png` });
  // Leave the form as it was (nothing saved yet).
  await admin.reload();
});

for (const layout of LAYOUTS) {
  test(`${NAMES[layout]}: desktop, phone, dark, and the password pages`, async ({ browser }) => {
    await chooseLayout(admin, layout);

    // Desktop, light.
    const desktop = await signedOut(browser, DESKTOP);
    const page = await desktop.newPage();
    await page.goto("/login");
    await expect(visible(page, "login-layout")).toHaveAttribute("data-layout", layout);
    const backdrop = visible(page, "login-backdrop");
    await expect(backdrop).toBeVisible();
    const kind = await backdrop.getAttribute("data-kind");
    if (kind === "illustration") await expect(page.getByTestId("login-illustration").filter({ visible: true }).first()).toBeVisible();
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
    if (layout === "split") {
      const box = await backdrop.boundingBox();
      expect(box!.width).toBeLessThan(DESKTOP.width * 0.7);
    } else {
      // The form floats on a card in the middle of the screen.
      const card = await visible(page, "login-card").boundingBox();
      expect(card).not.toBeNull();
      expect(Math.abs(card!.x + card!.width / 2 - DESKTOP.width / 2)).toBeLessThan(40);
      if (layout === "backdrop") {
        // Fills the whole window, the reserved scrollbar gutter included.
        const box = await backdrop.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(DESKTOP.width - 1);
        expect(box!.height).toBeGreaterThanOrEqual(DESKTOP.height - 1);
      }
    }
    // Keyboard: Tab from the email reaches the forgotten-password link, then the password.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Forgot password?" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.locator('input[type="password"]')).toBeFocused();
    await expectNoSidewaysScroll(page);
    await shot(page, `${layout}-desktop`);

    // The forgotten-password page uses the same layout.
    await page.goto("/login/forgot");
    await expect(visible(page, "login-layout")).toHaveAttribute("data-layout", layout);
    await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await shot(page, `${layout}-forgot-desktop`);
    await desktop.close();

    // Phone, light.
    const phone = await signedOut(browser, PHONE);
    const small = await phone.newPage();
    await small.goto("/login");
    await expect(visible(small, "login-layout")).toHaveAttribute("data-layout", layout);
    await expect(small.locator('input[type="password"]')).toBeInViewport();
    if (layout === "split") {
      const box = await visible(small, "login-backdrop").boundingBox();
      expect(box?.height ?? 0).toBeLessThan(260);
    } else {
      const card = await visible(small, "login-card").boundingBox();
      expect(card!.x).toBeGreaterThanOrEqual(0);
      expect(card!.x + card!.width).toBeLessThanOrEqual(PHONE.width);
    }
    await expectNoSidewaysScroll(small);
    await shot(small, `${layout}-phone`);
    await phone.close();

    // Dark mode (the colour scheme cookie a signed-in person may have left).
    for (const viewport of [DESKTOP, PHONE]) {
      const dark = await signedOut(browser, viewport, true);
      const night = await dark.newPage();
      await night.goto("/login");
      await expect(night.locator("html")).toHaveClass(/\bdark\b/);
      await expect(visible(night, "login-layout")).toHaveAttribute("data-layout", layout);
      // The label reads light on the dark card, not black on dark grey.
      const label = night.locator('label[for="email"]');
      const colour = await label.evaluate((el) => getComputedStyle(el).color);
      expect(brightness(colour)).toBeGreaterThan(150);
      // The accent (link) is the lighter dark-mode one, not the light-mode colour.
      const link = await night.getByRole("link", { name: "Forgot password?" }).evaluate((el) => getComputedStyle(el).color);
      expect(brightness(link)).toBeGreaterThan(140);
      await expectNoSidewaysScroll(night);
      await shot(night, `${layout}-${viewport === PHONE ? "phone" : "desktop"}-dark`);
      await dark.close();
    }
  });
}

/** Set one Appearance switch and check it is still so after a reload. Returns what it was. */
async function setPlace(page: Page, place: "signIn" | "home", on: boolean): Promise<boolean> {
  await page.goto("/administration/appearance");
  const toggle = visible(page, `backdrop-place-${place}`);
  await expect(toggle).toBeEnabled({ timeout: SETTLE });
  const was = await toggle.isChecked();
  if (was !== on) {
    await toggle.click();
    await expect(page.getByText(`turned ${on ? "on" : "off"}.`).first()).toBeVisible({ timeout: SETTLE });
  }
  await page.reload();
  await expect(visible(page, `backdrop-place-${place}`)).toBeChecked({ checked: on, timeout: SETTLE });
  return was;
}

test("the sign-in background and the Home header image each have their own switch", async ({ browser }) => {
  await chooseLayout(admin, "split");
  const hasImage = (await admin.request.get("/login-backdrop")).status() === 200;
  const homePhoto = async (count: number) => {
    await admin.goto("/");
    await expect(admin.locator(".nx-spot-band").filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });
    await expect(admin.locator(".nx-spot-photo").filter({ visible: true })).toHaveCount(count);
  };
  const signInKind = async () => {
    const context = await signedOut(browser, DESKTOP);
    const page = await context.newPage();
    await page.goto("/login");
    const kind = await visible(page, "login-backdrop").getAttribute("data-kind");
    await context.close();
    return kind;
  };

  const homeWas = await setPlace(admin, "home", false);
  await homePhoto(0);
  const signInWas = await setPlace(admin, "signIn", false);
  expect(await signInKind()).toBe("plain");

  // Off keeps the image: it comes back, and Home does not depend on the sign-in switch.
  await setPlace(admin, "home", true);
  await homePhoto(hasImage ? 1 : 0);
  await setPlace(admin, "signIn", true);
  expect(await signInKind()).toBe(hasImage ? "image" : "illustration");

  await setPlace(admin, "home", homeWas);
  await setPlace(admin, "signIn", signInWas);
});
