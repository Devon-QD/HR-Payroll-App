import { test } from "playwright/test";

/**
 * L0 visual baseline: screenshots of representative screens on STAGING at
 * desktop and phone widths, used to compare before/after the UI work.
 * Only runs with E2E_BASELINE=--baseline. Screenshots stay on the server
 * (~/hr-baselines); they are not committed (pay amounts are realistic).
 */
const ROUTES = [
  "/", "/people", "/people/leave", "/people/structure", "/contracts", "/payroll", "/payroll/runs",
  "/payroll/settings/nis", "/assets", "/reports", "/administration/access", "/me", "/me/leave",
];
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const DIR = process.env.E2E_BASELINE_DIR ?? "/tmp";

test.skip(process.env.E2E_BASELINE !== "--baseline" || !ADMIN, "baseline not requested");
test.use({ ignoreHTTPSErrors: true });

const RUNS = [
  ["desktop", { width: 1440, height: 900 }, "light"],
  ["phone", { width: 390, height: 844 }, "light"],
  ["desktop-dark", { width: 1440, height: 900 }, "dark"],
] as const;

for (const [label, viewport, scheme] of RUNS) {
  test(`baseline ${label}`, async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({ viewport, ignoreHTTPSErrors: true });
    // The per-user theme cookie (src/lib/theme/color-scheme.ts).
    await context.addCookies([{ name: "nx-color-scheme", value: scheme, url: baseURL! }]);
    const page = await context.newPage();
    await page.goto("/login");
    await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
    await page.locator('input[type="password"]').first().fill(PASSWORD);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
    for (const route of ROUTES) {
      await page.goto(route, { waitUntil: "networkidle" });
      const name = route === "/" ? "home" : route.slice(1).replaceAll("/", "_");
      await page.screenshot({ path: `${DIR}/${label}-${name}.png`, fullPage: true });
    }
    // One employee record (record band, tabs, detail cards).
    await page.goto("/people", { waitUntil: "networkidle" });
    // A real record (table on desktop, cards on phones), not "New person".
    await page
      .locator('main a[href^="/people/employees/"]:not([href$="/new"])')
      .filter({ visible: true })
      .first()
      .click();
    await page.waitForURL(/\/people\/employees\/(?!new)[^/]+/);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(600); // let the page transition finish
    await page.screenshot({ path: `${DIR}/${label}-employee-record.png`, fullPage: true });
    await context.close();
  });
}
