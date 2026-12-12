import { expect, test, type BrowserContext, type Page } from "playwright/test";

/**
 * EdgeConnect product brand on STAGING, light and dark: sidebar lockup and
 * footer, phone top bar, sign-in, loading screen, a printed report and the
 * browser icon. App screens show only EdgeConnect (plus a STAGING badge
 * here); printed documents keep the organisation's name, without a logo.
 * Read-only. Screenshots go to E2E_BASELINE_DIR when set.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const SETTLE_MS = 30_000;
const YEAR = new Date().getFullYear();

test.skip(!/:3443\b/.test(BASE) || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function scheme(context: BrowserContext, value: "light" | "dark") {
  const { hostname } = new URL(BASE);
  await context.addCookies([{ name: "nx-color-scheme", value, domain: hostname, path: "/" }]);
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE_MS });
}

async function shot(page: Page, name: string, opts: Parameters<Page["screenshot"]>[0] = {}) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/brand-${name}.png`, ...opts });
}

for (const mode of ["light", "dark"] as const) {
  test.describe(`${mode} mode`, () => {
    test.beforeEach(async ({ context }) => scheme(context, mode));

    test("sign-in: the EdgeConnect lockup once at the top, product footer below", async ({ page }) => {
      await page.goto("/login");
      // Exactly one lockup (top of the form panel), no organisation logo.
      await expect(page.getByTestId("edgeconnect-lockup").filter({ visible: true })).toHaveCount(1);
      await expect(page.getByTestId("edgeconnect-lockup").filter({ visible: true })).toContainText("EdgeConnect");
      await expect(page.locator('img[src^="/brand-logo"]')).toHaveCount(0);
      // The sign-in heading names the organisation. The product lockup stays EdgeConnect.
      await expect(page.getByRole("heading", { name: "Sign in to TURHC" })).toBeVisible();
      await expect(page.getByTestId("environment-badge").filter({ visible: true })).toHaveText(/staging/i);
      await expect(page).toHaveTitle(/EdgeConnect \(Staging\)/);
      const attribution = page.getByTestId("product-attribution");
      await expect(attribution).toHaveText("A product of Inverted Edge Solutions Limited");
      await expect(attribution).toHaveAttribute("href", "https://inverted-edge.com/");
      await expect(page.getByTestId("product-signature")).toContainText(`© ${YEAR}`);
      await expect(page.getByTestId("build-label")).toHaveText(/^v\d+\.\d+\.\d+/);
      await shot(page, `${mode}-signin`, { fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
      await shot(page, `${mode}-signin-phone`, { fullPage: true });
    });

    test("shell: one EdgeConnect lockup, staging badge, product signature", async ({ page }) => {
      await signIn(page);
      const brand = page.getByTestId("header-product-brand").filter({ visible: true }).first();
      await expect(brand).toContainText("EdgeConnect", { timeout: SETTLE_MS });
      await expect(page.locator('img[src^="/brand-logo"]')).toHaveCount(0);
      // App screens: no organisation name; staging is marked by its own badge.
      const header = page.locator('[data-slot="shell-header"]').filter({ visible: true }).first();
      await expect(header).not.toContainText("TURHC");
      await expect(header.getByTestId("environment-badge")).toHaveText(/staging/i);
      await shot(page, `${mode}-app`);
      const rail = page.locator('[data-slot="app-rail"]').first();
      if (await rail.count()) await shot(page, `${mode}-rail`, { clip: (await rail.boundingBox()) ?? undefined });

      // The account menu carries the attribution, year and version.
      await page.getByTestId("profile-badge").click();
      const info = page.getByTestId("account-product-info");
      await expect(info.getByTestId("product-attribution")).toHaveText("A product of Inverted Edge Solutions Limited");
      await expect(info.getByTestId("product-signature")).toContainText(`© ${YEAR}`);
      await expect(info.getByTestId("build-label")).toHaveText(/^v\d+\.\d+\.\d+/);
      await page.keyboard.press("Escape");

      // Rail only: the context panel folds away and comes back.
      await page.getByTestId("panel-collapse").click();
      await page.waitForTimeout(400);
      await shot(page, `${mode}-rail-only`, { clip: { x: 0, y: 0, width: 420, height: 300 } });
      await page.getByTestId("nav-toggle").click();
      await expect(page.locator("#ec-context-dock")).toBeVisible();

      // Phone: the top bar carries the mark.
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.getByTestId("header-product-brand")).toBeVisible();
      await expect(page.getByTestId("environment-badge").filter({ visible: true }).first()).toBeVisible();
      await shot(page, `${mode}-phone`);
    });

    test("loading screen and a printed report", async ({ page }) => {
      await signIn(page);
      await page.goto("/", { waitUntil: "commit" });
      await page.getByTestId("loading-brand").first().waitFor({ timeout: 5_000 }).then(
        () => shot(page, `${mode}-loading`),
        () => undefined, // the page was faster than the loading screen
      );

      await page.addInitScript(() => {
        window.print = () => undefined;
      });
      await page.goto("/reports/people/headcount/print");
      const footer = page.getByTestId("document-brand-footer").filter({ visible: true }).first();
      await expect(footer).toContainText("Generated with EdgeConnect", { timeout: SETTLE_MS });
      await expect(footer).toContainText(`© ${YEAR}`);
      // Printed documents keep the organisation's name (name only, no logo).
      await expect(page.locator(".report-print-header").filter({ visible: true }).first()).toContainText("TURHC");
      // The logo must have loaded (it prints with the page).
      await expect
        .poll(() => footer.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), { timeout: 10_000 })
        .toBe(true);
      await shot(page, `${mode}-report`, { fullPage: true });
    });
  });
}

test("browser icon is the brand mark", async ({ page, request }) => {
  const icon = await request.get("/icon.png");
  expect(icon.ok()).toBe(true);
  expect(icon.headers()["content-type"]).toContain("image/png");
  await page.goto("/login");
  await expect(page.locator('link[rel="icon"][href^="/icon.png"]')).toHaveCount(1);
  await expect(page.locator('link[rel="apple-touch-icon"][href^="/apple-icon.png"]')).toHaveCount(1);
});
