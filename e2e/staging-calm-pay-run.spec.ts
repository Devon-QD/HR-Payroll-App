import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * A calm pay run on STAGING (anonymised copy, refreshed every run): who does
 * what on the card, extra detail folded away, the approver's review page, and
 * paying by hand in three steps. Pays the newest posted run not yet sent.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_PAYROLL_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !APPROVER || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/calm-pay-run-${name}.png`, fullPage: true });
};
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function runIds(page: Page) {
  await page.goto("/payroll/runs");
  const links = page.locator('a[href^="/payroll/runs/c"]');
  await expect(links.first()).toBeAttached({ timeout: SETTLE });
  return links.evaluateAll((all) => [...new Set(all.map((link) => link.getAttribute("href")!.split("/")[3]!.split(/[?#]/)[0]!))]);
}
/** The first run whose card is one of these kinds. */
async function runWith(page: Page, kinds: string[]) {
  for (const id of (await runIds(page)).slice(0, 12)) {
    await page.goto(`/payroll/runs/${id}`);
    const card = page.getByTestId("pay-run-next-step");
    await expect(card).toBeVisible({ timeout: SETTLE });
    if (kinds.includes((await card.getAttribute("data-kind"))!)) return id;
  }
  return null;
}
async function phone(page: Page, name: string) {
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await noSideways(page)).toBeLessThanOrEqual(0);
  await shot(page, name);
  await page.setViewportSize({ width: 1440, height: 1000 });
}
async function approver(browser: Browser) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await signIn(page, APPROVER);
  return page;
}

test("an open run says who does what, and the approver has one page to review", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, ADMIN);
  const id = await runWith(page, ["problems", "approve"]);
  test.skip(!id, "no draft run on staging");
  await expect(page.getByTestId("who-does-what")).toContainText(/approve/);
  // Folded: the totals are one press away.
  await expect(page.getByTestId("pay-run-totals")).toBeHidden();
  await page.getByTestId("pay-run-totals-fold").locator("summary").first().click();
  await expect(page.getByTestId("pay-run-totals")).toBeVisible();
  await page.getByTestId("pay-run-totals-fold").locator("summary").first().click();
  await shot(page, "overview");
  await phone(page, "overview-phone");

  const other = await approver(browser);
  await other.goto(`/payroll/runs/${id}/review`);
  await expect(other.getByTestId("pay-run-review")).toBeVisible({ timeout: SETTLE });
  await expect(other.getByTestId("pay-run-totals")).toBeVisible();
  await expect(other.getByTestId("pay-run-problems")).toBeVisible();
  await expect(other.getByText("Your decision")).toBeVisible();
  await shot(other, "review");
  await phone(other, "review-phone");
  await other.context().close();
});

test("paying by hand is Prepare, Send, Match", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, ADMIN);
  const id = await runWith(page, ["bank"]);
  test.skip(!id, "no run waiting for the bank on staging");
  await page.goto(`/payroll/runs/${id}/payments`);
  const steps = page.getByTestId("bank-steps");
  await expect(steps).toBeVisible({ timeout: SETTLE });
  const prepare = steps.getByRole("button", { name: "Prepare payments" });
  if (await prepare.isVisible()) await prepare.click();
  const paid = steps.getByRole("button", { name: "I've paid everyone" });
  await expect(paid).toBeVisible({ timeout: SETTLE });
  await shot(page, "payments");
  await phone(page, "payments-phone");

  // It asks first, and "Not yet" changes nothing.
  await paid.click();
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: "Not yet" }).click();
  await expect(steps.locator('[data-step="send"]')).toHaveAttribute("data-state", "current");
  await paid.click();
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: "Yes, they are sent" }).click();
  await expect(steps.locator('[data-step="send"]')).toHaveAttribute("data-state", "done", { timeout: SETTLE });
  await steps.getByRole("button", { name: "They all match" }).click();
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: "Yes, they match" }).click();
  await expect(steps.locator('[data-step="match"]')).toHaveAttribute("data-state", "done", { timeout: SETTLE });
  await shot(page, "payments-done");
});

test("a closed run says the month is done", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, ADMIN);
  const id = await runWith(page, ["done"]);
  test.skip(!id, "no closed run on staging");
  await expect(page.getByTestId("pay-run-next-step")).toContainText(/is (done|closed)\./);
  await shot(page, "closed");
});
