import { expect, test, type BrowserContext, type Page } from "playwright/test";

/**
 * EdgeConnect product brand on STAGING, light and dark: sidebar lockup and
 * footer, phone top bar, sign-in footer, loading screen, a printed report
 * and the browser icon. The organisation's own logo/name must stay.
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

    test("sign-in keeps the organisation logo and adds the EdgeConnect footer", async ({ page }) => {
      await page.goto("/login");
      await expect(page.getByTestId("edgeconnect-lockup").first()).toContainText("EdgeConnect");
      const attribution = page.getByTestId("product-attribution");
      await expect(attribution).toHaveText("A product of Inverted Edge Solutions Limited");
      await expect(attribution).toHaveAttribute("href", "https://inverted-edge.com/");
      await expect(page.getByTestId("product-signature")).toContainText(`© ${YEAR}`);
      await expect(page.getByTestId("build-label")).toHaveText(/^v\d+\.\d+\.\d+/);
      await shot(page, `${mode}-signin`, { fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
      await shot(page, `${mode}-signin-phone`, { fullPage: true });
    });

    test("sidebar: EdgeConnect above the organisation, footer below", async ({ page }) => {
      await signIn(page);
      const brand = page.getByTestId("sidebar-product-brand").filter({ visible: true }).first();
      await expect(brand).toContainText("EdgeConnect", { timeout: SETTLE_MS });
      await expect(page.getByTestId("sidebar-org-name").filter({ visible: true }).first()).not.toHaveText("");
      await expect(page.getByTestId("sidebar-footer").getByTestId("product-attribution")).toBeVisible();
      await shot(page, `${mode}-app`);
      const sidebar = page.locator('[data-slot="sidebar-container"]').first();
      if (await sidebar.count()) await shot(page, `${mode}-sidebar`, { clip: (await sidebar.boundingBox()) ?? undefined });

      // Collapsed: the Inverted Edge mark stays above the organisation logo.
      await page.locator('[data-slot="sidebar-collapse"]').first().click();
      await page.waitForTimeout(400);
      await shot(page, `${mode}-sidebar-collapsed`, { clip: { x: 0, y: 0, width: 260, height: 300 } });
      await page.locator('[data-slot="sidebar-collapse"]').first().click();

      // Phone: the top bar carries the mark.
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.getByTestId("header-product-brand")).toBeVisible();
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
      await shot(page, `${mode}-report`, { fullPage: true });
    });
  });
}

test("browser icon is the brand mark", async ({ page, request }) => {
  const icon = await request.get("/icon.svg");
  expect(icon.ok()).toBe(true);
  expect(icon.headers()["content-type"]).toContain("svg");
  await page.goto("/login");
  await expect(page.locator('link[rel="icon"][href^="/icon.svg"]')).toHaveCount(1);
  const svg = await icon.text();
  await page.goto("about:blank");
  await page.setContent(`
    <body style="margin:0;display:flex;font-family:sans-serif">
      ${["#ffffff", "#202124"].map((bg) => `
        <div style="background:${bg};padding:24px;display:flex;gap:24px;align-items:end">
          ${[16, 32, 64, 128].map((s) => `<img width="${s}" height="${s}" src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}">`).join("")}
        </div>`).join("")}
    </body>`);
  await shot(page, "favicon-light-dark", { clip: { x: 0, y: 0, width: 720, height: 180 } });
});
