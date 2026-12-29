import { expect, test, type Page } from "playwright/test";

import { isDownloadPath } from "../src/lib/download-path";

/**
 * Opening a page never requests a file on STAGING (read-only). Next.js loads
 * page links in the background; a download linked that way used to run on
 * view, which logged exports and could mark a bank file as exported.
 * Images (photos, logos) are meant to load, so only fetches count.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD,
  "staging only",
);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("opening a page does not request its downloads", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page);
  const requested = new Set<string>();
  let current = "";
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (request.resourceType() === "fetch" && isDownloadPath(pathname)) {
      requested.add(`${current}: ${pathname.replace(/\/c[a-z0-9]{20,}/g, "/…")}`);
    }
  });
  const open = async (path: string) => {
    current = path.replace(/\/c[a-z0-9]{20,}/g, "/…");
    await page.goto(path);
    await page.waitForTimeout(1500);
    // Scroll, so links further down come on screen too.
    await page.mouse.move(800, 600);
    await page.mouse.wheel(0, 4000);
    await page.waitForTimeout(1000);
    for (const menu of await page.locator('main button[aria-haspopup="menu"]').filter({ visible: true }).all()) {
      const label = (await menu.getAttribute("aria-label")) ?? "";
      if (!/action|export|more|report/i.test(label)) continue;
      await menu.click();
      await page.waitForTimeout(600);
      await page.keyboard.press("Escape");
      break;
    }
  };

  await open("/assets");
  await open("/administration/audit");
  await open("/payroll/payment-instructions/import");
  await open("/reports/payroll/remittance");
  await open("/reports/people/headcount");

  await open("/payroll/runs");
  const runs = await page
    .locator('main a[href^="/payroll/runs/"]')
    .evaluateAll((links) => [
      ...new Set(
        links
          .map((link) => /^\/payroll\/runs\/(c[a-z0-9]{20,})/.exec(link.getAttribute("href") ?? "")?.[1])
          .filter((id): id is string => Boolean(id)),
      ),
    ]);
  expect(runs.length, "staging has pay runs").toBeGreaterThan(0);
  for (const id of runs.slice(0, 3)) {
    for (const tab of ["payslips", "payments", "paysheet"]) await open(`/payroll/runs/${id}/${tab}`);
    const batch = await page.goto(`/payroll/runs/${id}/payments`).then(() =>
      page.locator(`main a[href^="/payroll/runs/${id}/payments/"]`).evaluateAll(
        (links) => links.map((link) => link.getAttribute("href")!).find((href) => /\/payments\/c[a-z0-9]{20,}$/.test(href)),
      ),
    );
    if (batch) await open(batch);
  }

  expect([...requested]).toEqual([]);
});

test("the Assets export still downloads, once", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets");
  let requests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/assets/export") requests += 1;
  });
  const download = page.waitForEvent("download");
  // The download is in the menu beside Add. Opening the menu must not start it.
  const link = page.locator('a[href^="/assets/export"]').filter({ visible: true }).first();
  await expect(async () => {
    if (!(await link.isVisible())) await page.getByRole("button", { name: "More for items" }).filter({ visible: true }).click();
    await expect(link).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await page.waitForTimeout(500);
  expect(requests).toBe(0);
  await link.click();
  expect((await download).suggestedFilename()).toMatch(/\.(csv|xlsx)$/);
  expect(requests).toBe(1);
  await expect(page).toHaveURL(/\/assets$/);
});

test("old bank export entries say they may be automatic; a new one does not", async ({ page }) => {
  await signIn(page);
  await page.goto("/administration/audit?action=EXPORT&entityType=PayRun&query=disbursement&dateTo=2026-12-11");
  await expect(page.getByText("May be automatic", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await page.goto("/administration/audit?action=EXPORT&entityType=PayRun&dateFrom=2026-12-13");
  await expect(page.getByText(/^Events$/).first()).toBeVisible();
  await expect(page.getByText("May be automatic", { exact: true })).toHaveCount(0);
});
