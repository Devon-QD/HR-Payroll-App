import { expect, test, type Page } from "playwright/test";

/**
 * Gratuity for a contract that ends early, on STAGING: someone must choose
 * time worked or none, approval waits for it, and the employee does not learn
 * the planned last day from it. run-e2e.sh plans one last day 400 days ahead.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const LEAVER = process.env.E2E_EARLY_EXIT_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gratuity-early-${name}.png`, fullPage: true });
}

const lastDay = new Date(Date.now() + 400 * 86_400_000);

test("a contract that ends early needs a gratuity choice, and either can be chosen", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, ADMIN);

  // The list shows it in the year it really ends, with no plain Recalc.
  await page.goto(`/payroll/gratuity?year=${lastDay.getUTCFullYear()}&tab=unpaid`);
  const row = page.getByRole("row").filter({ hasText: "Ends early." }).first();
  await expect(row).toBeVisible();
  await expect(row.getByRole("button", { name: "Recalc" })).toHaveCount(0);
  await expect(row.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await expect(row.getByRole("button", { name: "Save choice" })).toBeDisabled();
  await shot(page, "list");
  const contractUrl = (await row.locator('a[href*="/contracts/"]').first().getAttribute("href"))!;

  await page.goto(`${contractUrl}?tab=gratuity`);
  const form = page.getByTestId("early-exit-gratuity");
  await expect(page.getByText(/This contract ends early, on/)).toBeVisible();
  await expect(form.getByText(/before tax, .* after/)).toBeVisible();
  await shot(page, "choose");

  await form.getByRole("radio", { name: "For time worked" }).check();
  await form.getByRole("button", { name: "Save choice" }).click();
  await expect(page.getByText(/Chosen: for time worked\./)).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toBeVisible();
  await shot(page, "time-worked");

  await form.getByRole("radio", { name: "No gratuity" }).check();
  await form.getByRole("button", { name: "Save again" }).click();
  await expect(page.getByText(/Chosen: no gratuity\./)).toBeVisible();
  await expect(page.getByText("NO GRATUITY", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await shot(page, "none");

  // Phone width: the two choices stack and nothing runs off the page.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await shot(page, "phone");

  if (LEAVER) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const own = await context.newPage();
    await signIn(own, LEAVER);
    for (const [index, url] of ["/me/contracts", contractUrl].entries()) {
      await own.goto(url);
      await own.waitForLoadState("networkidle");
      // Their real contract, not a "not found" page.
      await expect(
        index === 0
          ? own.locator(`a[href^="${contractUrl}"]`).filter({ visible: true }).first()
          : own.getByText("Your employment contract").filter({ visible: true }).first(),
      ).toBeVisible();
      await shot(own, `employee-${index + 1}`);
      await expect(own.locator("body")).not.toContainText(/ends early|no gratuity|time worked/i);
    }
    await context.close();
  }
});
