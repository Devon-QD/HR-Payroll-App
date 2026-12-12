import { expect, test, type Page } from "playwright/test";

/**
 * Organisation logo on STAGING (owner, 4 Dec 2026): EdgeConnect is the only
 * brand mark. The organisation's uploaded logo is never shown (sidebar, phone
 * top bar, sign-in pages, reports), and Settings → Appearance no longer
 * offers the logo card. A stored logo is kept, unused: /brand-logo still
 * serves it. Read-only.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

/** No <img> that points at the organisation logo route. */
async function expectNoOrgLogo(page: Page) {
  await expect(page.locator('img[src^="/brand-logo"]')).toHaveCount(0);
  await expect(page.getByTestId("org-logo")).toHaveCount(0);
  await expect(page.getByTestId("login-logo")).toHaveCount(0);
}

test("sign-in pages show only the EdgeConnect lockup", async ({ page }) => {
  for (const path of ["/login", "/login/forgot"]) {
    await page.goto(path);
    await expect(page.getByTestId("edgeconnect-lockup").first()).toBeVisible({ timeout: SETTLE });
    await expectNoOrgLogo(page);
  }
});

test("signed in: no organisation logo anywhere, no logo card in Appearance", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });

  await expect(page.getByTestId("header-product-brand").filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });
  await expectNoOrgLogo(page);

  await page.goto("/administration/appearance");
  await expect(page.getByRole("heading", { name: "Branding & sign-in page" }).first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("org-logo-form")).toHaveCount(0);
  await expectNoOrgLogo(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/logo-appearance-no-card.png` });

  await page.addInitScript(() => {
    window.print = () => undefined;
  });
  await page.goto("/reports/people/headcount/print");
  await expect(page.getByTestId("document-brand-footer").filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });
  await expectNoOrgLogo(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByTestId("header-product-brand")).toBeVisible({ timeout: SETTLE });
  await expectNoOrgLogo(page);
});
