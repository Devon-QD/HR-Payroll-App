import { expect, test, type Page } from "playwright/test";

/**
 * Payslips with no email server set up (v0.265.0), on STAGING, which never has
 * one: releasing opens them in the app, and nothing says they are undelivered.
 * Releases one posted run's payslips if any still wait; nothing can be emailed.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

test("payslips are released in the app and never called undelivered", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page);
  await expect(page.locator("main")).toBeVisible({ timeout: SETTLE });
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await expect(page.getByText(/Payslips not delivered|undelivered payslip/)).toHaveCount(0);

  await page.goto("/reports/payroll/payslip-delivery");
  await expect(page.getByText("Email isn't set up, so only releasing is tracked", { exact: false }).first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByText(/Email (pending|failed)/)).toHaveCount(0);

  // The run the report still lists, else the newest posted one.
  const waiting = page.locator('main a[href^="/payroll/runs/"][href$="/payslips"]').first();
  let path = (await waiting.count()) > 0 ? await waiting.getAttribute("href") : null;
  if (!path) {
    await page.goto("/payroll/runs");
    const posted = page.locator('a[href^="/payroll/runs/c"]').filter({ visible: true });
    await expect(posted.first()).toBeAttached({ timeout: SETTLE });
    const ids = await posted.evaluateAll((links) => [...new Set(links.map((link) => link.getAttribute("href")!.split("/")[3]!.split("?")[0]!))]);
    for (const id of ids.slice(0, 8)) {
      await page.goto(`/payroll/runs/${id}/payslips`);
      await expect(page.getByText("Included payslips")).toBeVisible({ timeout: SETTLE });
      if ((await page.getByText("Release and email").count()) > 0) { path = `/payroll/runs/${id}/payslips`; break; }
    }
  }
  expect(path, "a posted run").not.toBeNull();
  await page.goto(path!);
  await expect(page.getByText("Email isn't set up, so nothing is emailed", { exact: false })).toBeVisible({ timeout: SETTLE });
  await expect(page.getByRole("button", { name: /Retry|Release & email/ })).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/payslips-without-email-before.png` });
  const release = page.getByRole("button", { name: "Release payslips" });
  if (await release.isVisible()) {
    await release.click();
    // It asks first: "Not yet" releases nothing.
    await page.getByRole("dialog").getByRole("button", { name: "Not yet" }).click();
    await expect(release).toBeVisible();
    await release.click();
    await page.getByRole("dialog").getByRole("button", { name: /^Release \d+ payslips?$/ }).click();
    await expect(page.getByText(/Released \d+ payslips?\. Each person can now open theirs/).first()).toBeVisible({ timeout: SETTLE });
  }
  await expect(page.getByRole("button", { name: "Payslips released" })).toBeVisible({ timeout: SETTLE });
  await expect(page.getByText(/email(s)? queued|Email pending|Email failed|\d+ no email/)).toHaveCount(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/payslips-without-email-after.png` });
});
