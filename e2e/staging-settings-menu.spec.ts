import { expect, test, type Page } from "playwright/test";

/**
 * Settings menu on STAGING, read-only: every link opens, pages that share a
 * link have tabs between them, and old addresses still land somewhere.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(300_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/settings-${name}.png` });
}

const TAB_SETS: Record<string, string[]> = {
  "Statutory rates pages": [
    "/payroll/settings",
    "/payroll/settings/nis",
    "/payroll/settings/nis/class-z",
    "/payroll/settings/paye",
    "/payroll/settings/health",
    "/payroll/settings/what-if",
  ],
  "Employer & TD4 filing pages": ["/payroll/settings/filing", "/payroll/settings/td4"],
  "Salary payment files pages": ["/payroll/settings/ach", "/payroll/settings/export-profiles"],
  "Email pages": ["/administration/notifications/email", "/administration/notifications/email/setup"],
  "Leave year & holidays pages": ["/people/leave/holidays", "/people/leave/year"],
  "Leave approval options pages": [
    "/people/leave/workflow",
    "/people/leave/workflow/routing",
    "/people/leave/workflow/profiles",
  ],
};

const MOVED: [string, RegExp][] = [
  ["/settings/two-step-verification", /\/settings\/security/],
  ["/settings/deletion", /\/settings\/security/],
  ["/settings/changelog", /\/whats-new$/],
  ["/payroll/settings/institutions", /\/payroll\/settings\/ach\/banks$/],
];

test("every Settings link opens a page", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible({ timeout: SETTLE });
  await shot(page, "hub");
  const hrefs = await page
    .locator("main section[id] a[href^='/']")
    .evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute("href")!))]);
  console.log(`settings: ${hrefs.length} links`);
  expect(hrefs.length).toBeGreaterThanOrEqual(30);
  for (const href of hrefs) {
    const response = await page.goto(href);
    expect(response?.status(), href).toBeLessThan(400);
    await expect(page.locator("h1").filter({ visible: true }).first(), href).toBeVisible({ timeout: SETTLE });
    await expect(page.getByRole("heading", { name: /not found|went wrong/i }), href).toHaveCount(0);
  }
});

test("pages that share a link have tabs between them", async ({ page }) => {
  await signIn(page);
  for (const [name, paths] of Object.entries(TAB_SETS)) {
    for (const path of paths) {
      await page.goto(path);
      const tabs = page.getByRole("navigation", { name });
      await expect(tabs, path).toBeVisible({ timeout: SETTLE });
      await expect(tabs.getByRole("link"), path).toHaveCount(paths.length);
      await expect(tabs.locator('[aria-current="page"]'), path).toHaveAttribute("href", path);
    }
    await page.goto(paths[0]!);
    await page.getByRole("navigation", { name }).getByRole("link").nth(1).click();
    await page.waitForURL((url) => url.pathname === paths[1], { timeout: SETTLE });
    await shot(page, paths[1]!.split("/").filter(Boolean).join("-"));
  }
  await page.goto("/payroll/settings/paye/new");
  await expect(page.getByRole("navigation", { name: "Statutory rates pages" })).toHaveCount(0);
});

test("old addresses go to the combined pages", async ({ page }) => {
  await signIn(page);
  for (const [from, to] of MOVED) {
    await page.goto(from);
    await expect(page, from).toHaveURL(to, { timeout: SETTLE });
  }
  await page.goto("/settings/security");
  await expect(page.getByTestId("mfa-switch-toggle")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("record-deletion-toggle")).toBeVisible();
  await shot(page, "security");
  await page.goto("/payroll/settings/ach/banks");
  await expect(page.getByRole("heading", { name: "Banks & routing", level: 1 })).toBeVisible({ timeout: SETTLE });
  await shot(page, "banks");
});
