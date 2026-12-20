import { expect, test, type Page } from "playwright/test";

/**
 * EdgeConnect hybrid shell on STAGING: global header, app rail, context
 * panel and workspace. Covers deep links, per-app navigation memory,
 * back/forward, shared destinations, the three navigation modes, the
 * launcher (pin, reorder, reset), keyboard use, the command palette, and
 * the tablet flyout and phone drawer. Read-only: preferences live in the
 * browser (cookie + localStorage) and are reset at the end.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(BASE) || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/shell-${name}.png` });
}

const shell = (page: Page) => page.locator(".ec-shell");
const railApps = (page: Page) =>
  page.locator('[data-slot="app-rail"] [data-rail-item][data-app]').evaluateAll((els) => els.map((el) => el.getAttribute("data-app")));
const current = (page: Page, testId: string) => expect(page.getByTestId(testId)).toHaveAttribute("aria-current", "page", { timeout: SETTLE });

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("deep links, navigation memory, back/forward and shared destinations", async ({ page }) => {
  await page.goto("/people");
  const record = await page.locator('a[href^="/people/employees/"]').first().getAttribute("href");
  await page.goto(record!);
  await current(page, "rail-people");
  await current(page, "nav-people-directory");
  await shot(page, "deep-link");

  // Each app remembers the last page opened in it.
  await page.goto("/assets/locations");
  await current(page, "rail-assets");
  await page.goto("/payroll/runs");
  await expect(page.getByTestId("rail-assets")).toHaveAttribute("href", "/assets/locations");
  await page.getByTestId("rail-assets").click();
  await page.waitForURL((url) => url.pathname === "/assets/locations", { timeout: SETTLE });
  await page.reload();
  await page.goto("/");
  await expect(page.getByTestId("rail-assets")).toHaveAttribute("href", "/assets/locations");
  // The open app's rail entry goes back to its starting page.
  await page.goto("/assets/locations");
  await expect(page.getByTestId("rail-assets")).toHaveAttribute("href", "/assets/overview");

  // Back and forward keep the rail and panel in step.
  await page.goto("/payroll/salaries");
  await page.goto("/people/leave");
  await page.goBack();
  await current(page, "rail-finance");
  await current(page, "nav-finance-salaries");
  await page.goForward();
  await current(page, "rail-people");

  // A page shared by two apps stays in the app it was opened from.
  await page.goto("/payroll/runs");
  await page.getByTestId("nav-finance-settings").click();
  await page.waitForURL((url) => url.pathname === "/payroll/settings", { timeout: SETTLE });
  await current(page, "rail-finance");
  await page.goto("/settings");
  // NIS classes is a tab on Statutory rates (v0.95.0 Settings menu).
  await page.locator('#ec-context-dock a[href="/payroll/settings"]').click();
  await page.waitForURL((url) => url.pathname === "/payroll/settings", { timeout: SETTLE });
  await page.locator('main a[href="/payroll/settings/nis"]').first().click();
  await page.waitForURL((url) => url.pathname === "/payroll/settings/nis", { timeout: SETTLE });
  await current(page, "rail-settings");

  // An app whose remembered page another app also lists still opens in
  // itself, from any app and after a reload (Finance → Payroll reports).
  await page.goto("/payroll/runs");
  await expect(async () => {
    await page.getByTestId("nav-finance-reports").click();
    await page.waitForURL((url) => url.pathname === "/reports", { timeout: 1000 });
  }).toPass({ timeout: SETTLE });
  await current(page, "rail-finance");
  await page.reload();
  await current(page, "rail-finance");
  await current(page, "nav-finance-reports");
  await page.goto("/reports");
  await current(page, "rail-insights");
  await expect(page.getByTestId("rail-finance")).toHaveAttribute("href", "/reports?category=payroll");
  // Retry a click that lands before hydration (a full load keeps the tab's last app).
  await expect(async () => {
    const finance = page.getByTestId("rail-finance");
    if ((await finance.getAttribute("aria-current")) !== "page") await finance.click();
    await expect(finance).toHaveAttribute("aria-current", "page", { timeout: 1000 });
  }).toPass({ timeout: SETTLE });
  expect(new URL(page.url()).search).toBe("?category=payroll");
  await current(page, "nav-finance-reports");

  // A page that is not found is not remembered.
  await page.goto("/assets/does-not-exist-e2e");
  await expect(page.getByText("Page not found", { exact: true }).filter({ visible: true })).toBeVisible({ timeout: SETTLE });
  await page.goto("/");
  await expect(page.getByTestId("rail-assets")).not.toHaveAttribute("href", "/assets/does-not-exist-e2e");
});

test("navigation modes: rail and panel, rail only with flyout, focus", async ({ page }) => {
  await page.goto("/people");
  await expect(shell(page)).toHaveAttribute("data-mode", "expanded");
  await expect(shell(page)).toHaveAttribute("data-panel", "docked");

  await page.getByTestId("panel-collapse").click();
  await expect(shell(page)).toHaveAttribute("data-mode", "compact");
  await expect(shell(page)).toHaveAttribute("data-panel", "hidden");
  await page.getByTestId("rail-people").click();
  await expect(page.getByTestId("context-flyout")).toBeVisible();
  await shot(page, "flyout");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("context-flyout")).toHaveCount(0);

  // The mode is a preference: it survives a reload, from the first paint.
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(shell(page)).toHaveAttribute("data-mode", "compact");
  // The first click can land before hydration; retry until it takes.
  await expect(async () => {
    await page.getByTestId("nav-toggle").click();
    await expect(shell(page)).toHaveAttribute("data-panel", "docked", { timeout: 1_000 });
  }).toPass({ timeout: SETTLE });

  await page.getByTestId("focus-toggle").click();
  await expect(shell(page)).toHaveAttribute("data-mode", "focus");
  await shot(page, "focus");
  await page.keyboard.press("Control+Shift+Backslash");
  await expect(shell(page)).toHaveAttribute("data-mode", "expanded");
  await page.keyboard.press("Control+Backslash");
  await expect(shell(page)).toHaveAttribute("data-panel", "hidden");
  await page.keyboard.press("Control+Backslash");
  await expect(shell(page)).toHaveAttribute("data-panel", "docked");
});

test("launcher: pin, reorder and reset the rail; keyboard and palette", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("rail-all-apps").click();
  await expect(page.getByTestId("app-launcher")).toBeVisible();
  await shot(page, "launcher");
  await page.getByTestId("pin-registry").click();
  await expect(page.getByTestId("rail-registry")).toHaveCount(0);
  await page.getByTestId("move-up-finance").click();
  await expect.poll(async () => {
    const order = await railApps(page);
    return order.indexOf("finance") < order.indexOf("people");
  }).toBe(true);
  await page.keyboard.press("Escape");
  await page.reload();
  await expect.poll(async () => (await railApps(page)).includes("registry")).toBe(false);

  // An app that is open but not pinned still shows while it is open.
  await page.goto("/registry");
  await expect(page.getByTestId("rail-registry")).toHaveAttribute("data-transient", "");
  await page.getByTestId("rail-all-apps").click();
  await page.getByTestId("rail-reset").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("rail-registry")).not.toHaveAttribute("data-transient", "");

  // Arrow keys and Home/End move through the rail.
  await page.getByTestId("rail-home").focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("rail-me")).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByTestId("rail-settings")).toBeFocused();

  // The command palette lists the applications.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("finance");
  await expect(page.locator("[cmdk-group-heading]", { hasText: "Applications" })).toBeVisible();
  await page.keyboard.press("Escape");
});

test("tablet flyout and phone drawer", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 1180 });
  await page.goto("/people");
  await expect(page.locator('[data-slot="app-rail"]').first()).toBeVisible();
  await expect(page.locator("#ec-context-dock")).toBeHidden();
  const flyout = page.getByTestId("context-flyout");
  // The first click can land before hydration; retry until it takes.
  await expect(async () => {
    await page.getByTestId("nav-toggle").click();
    await expect(flyout).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: SETTLE });
  await flyout.locator('a[href="/contracts"]').click();
  await page.waitForURL((url) => url.pathname.startsWith("/contracts"), { timeout: SETTLE });
  await expect(flyout).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/people");
  await expect(page.locator('[data-slot="app-rail"]').first()).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const drawer = page.getByTestId("nav-drawer");
  await expect(async () => {
    await page.getByTestId("nav-toggle").click();
    await expect(drawer).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: SETTLE });
  await drawer.locator('[data-rail-item][data-app="finance"]').click();
  await expect(drawer.locator('[data-slot="context-panel"][data-app="finance"]')).toBeVisible();
  await shot(page, "phone-drawer");
  await drawer.locator('a[href="/payroll/runs"]').click();
  await page.waitForURL((url) => url.pathname === "/payroll/runs", { timeout: SETTLE });
  await expect(drawer).toBeHidden();
  await page.getByTestId("nav-toggle").click();
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(page.getByTestId("nav-toggle")).toBeFocused();
});
