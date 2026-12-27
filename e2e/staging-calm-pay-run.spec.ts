import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * A calm pay run on STAGING (anonymised copy, refreshed every run): one month
 * from the draft to "January is done", with the approver's review page and
 * paying by hand in three steps.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_PAYROLL_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;
const MONTH = "2027-01";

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
async function approver(browser: Browser) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await signIn(page, APPROVER);
  return page;
}
async function phone(page: Page, name: string) {
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await noSideways(page), `${name} fits a phone`).toBeLessThanOrEqual(0);
  await shot(page, name);
  await page.setViewportSize({ width: 1440, height: 1000 });
}
/** Answers the question a button asks. */
const answer = (page: Page, name: string | RegExp) => page.getByRole("alertdialog").or(page.getByRole("dialog")).filter({ visible: true }).getByRole("button", { name }).click();

test("a month from start to finish", async ({ page, browser }) => {
  test.setTimeout(420_000);
  await signIn(page, ADMIN);
  await page.goto("/payroll/runs/new");
  await page.locator("#periodKey").fill(MONTH);
  await page.locator('input[name="payeeGroup"][value="EMPLOYEE"]').check({ force: true });
  await page.getByRole("button", { name: "Create draft run" }).first().click();
  await page.waitForURL((url) => /^\/payroll\/runs\/(?!new$)[^/]+/.test(url.pathname), { timeout: 90_000 });
  const run = `/payroll/runs/${new URL(page.url()).pathname.split("/")[3]!}`;
  await page.goto(run);

  // Who does what, and the detail folded away.
  const card = page.getByTestId("pay-run-next-step");
  await expect(page.getByTestId("who-does-what")).toContainText(/You prepared this run, so .* After that, you can post it\./, { timeout: SETTLE });
  await expect(page.getByRole("button", { name: "Review and approve" })).toHaveCount(0);
  await expect(page.getByTestId("pay-run-totals")).toBeHidden();
  await shot(page, "1-overview");
  await phone(page, "1-overview-phone");
  // The preparer can look at the review page but not decide.
  await page.goto(`${run}/review`);
  await expect(page.getByTestId("pay-run-review")).toContainText("You prepared this run, so");
  await expect(page.getByRole("button", { name: "Approve paysheet" })).toHaveCount(0);

  const other = await approver(browser);
  await other.goto(run);
  await expect(other.getByTestId("who-does-what")).toContainText("You can approve this run.");
  await other.getByRole("button", { name: "Review and approve" }).click();
  await expect(other.getByTestId("pay-run-review")).toBeVisible({ timeout: SETTLE });
  await expect(other.getByTestId("pay-run-totals")).toBeVisible();
  await expect(other.getByTestId("pay-run-problems")).toBeVisible();
  await shot(other, "2-review");
  await phone(other, "2-review-phone");
  await other.locator("#approvalNote").fill("Calm pay run test");
  await other.getByRole("button", { name: "Approve paysheet" }).click();
  await other.waitForURL((url) => url.pathname === run, { timeout: 90_000 });
  await expect(other.getByTestId("who-does-what")).toContainText("You approved this run, so another payroll officer posts it.", { timeout: SETTLE });
  await other.context().close();

  await page.goto(run);
  await page.getByRole("button", { name: "Post paysheet" }).first().click();
  await answer(page, "Post paysheet");
  await expect(card).toHaveAttribute("data-kind", "bank", { timeout: 90_000 });

  // Prepare, Send, Match.
  await page.goto(`${run}/payments`);
  const steps = page.getByTestId("bank-steps");
  const step = (id: string) => steps.locator(`[data-step="${id}"]`);
  await steps.getByRole("button", { name: "Prepare payments" }).click();
  await expect(step("prepare")).toHaveAttribute("data-state", "done", { timeout: SETTLE });
  await shot(page, "3-payments");
  await phone(page, "3-payments-phone");
  const paid = steps.getByRole("button", { name: "I've paid everyone" });
  await paid.click();
  await answer(page, "Not yet");
  await expect(step("send")).toHaveAttribute("data-state", "current");
  await paid.click();
  await answer(page, "Yes, they are sent");
  await expect(step("send")).toHaveAttribute("data-state", "done", { timeout: SETTLE });
  await steps.getByRole("button", { name: "They all match" }).click();
  await answer(page, "Yes, they match");
  await expect(step("match")).toHaveAttribute("data-state", "done", { timeout: SETTLE });
  await shot(page, "4-payments-done");

  await page.goto(`${run}/payslips`);
  await page.getByRole("button", { name: "Release payslips" }).first().click();
  await answer(page, /^Release \d+ payslips?$/);
  await expect(page.locator("[data-sonner-toast]").first()).toBeVisible({ timeout: SETTLE });

  await page.goto(run);
  await expect(card).toBeVisible({ timeout: SETTLE });
  await expect(card).toHaveAttribute("data-kind", "close", { timeout: SETTLE });
  await shot(page, "5-before-closing");
  await card.getByRole("button", { name: "Close run" }).click();
  await answer(page, /^Close (pay )?run$/);
  await expect(card).toContainText(/ is done\. \d+ (people were|person was) paid\./, { timeout: SETTLE });
  await expect(card).toContainText("Thank you all.");
  await shot(page, "6-done");
  await phone(page, "6-done-phone");
});
