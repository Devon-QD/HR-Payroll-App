import { expect, test, type Page } from "playwright/test";

import { applyForLeave } from "./governance-helpers";

/**
 * "Clear words, no dead ends" on STAGING: Request a change opens the form,
 * a sent leave request says who has it, search finds guides and meanings,
 * and New has Ask for help. The leave request made here is withdrawn.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/clear-words-${name}.png` });
};

test("an employee can ask for a change, ask for help and find a how-to", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, EMPLOYEE);
  await page.goto("/me/leave");
  await page.getByRole("button", { name: "Request a change" }).click();
  await page.waitForURL(/\/me#update-details$/, { timeout: SETTLE });
  await expect(page.getByTestId("my-details-changes")).toBeInViewport({ timeout: SETTLE });
  await shot(page, "request-a-change");

  await page.getByRole("button", { name: "Create new" }).click();
  await expect(page.getByRole("menuitem", { name: "Ask for help" })).toBeVisible();
  await shot(page, "new-menu");
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/Search people, pages/).fill("payslip");
  await expect(page.getByRole("option", { name: /Read your payslip/ })).toBeVisible({ timeout: SETTLE });
  await shot(page, "search-guide");
  await page.getByPlaceholder(/Search people, pages/).fill("surcharge");
  await page.getByRole("group", { name: "What words mean" }).getByRole("option", { name: /^Health Surcharge/ }).first().click();
  await page.waitForURL(/\/guides#health-surcharge$/, { timeout: SETTLE });
});

test("a sent leave request says who has it", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, EMPLOYEE);
  // This person's vacation opens in the last month of their contract year, 12 December to 11 January.
  const now = new Date();
  const opens = Date.UTC(now.getUTCFullYear() + (now.getUTCMonth() === 11 ? 1 : 0), 11, 12);
  const id = await applyForLeave(page, Math.ceil((opens - now.getTime()) / (7 * 86_400_000)));
  await expect(page.getByTestId("leave-sent")).toContainText(/^Sent to |^Leave request sent/, { timeout: SETTLE });
  await shot(page, "leave-sent");
  // Opened later, it is a plain request again.
  await page.goto(`/people/leave/${id}`);
  await expect(page.getByText("What’s next")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("leave-sent")).toHaveCount(0);
  // Withdrawing is folded away at the end of the page.
  await page.getByText("Withdraw request", { exact: true }).filter({ visible: true }).last().click();
  await page.getByRole("button", { name: /withdraw/i }).filter({ visible: true }).last().click();
  const dialog = page.getByRole("dialog").or(page.getByRole("alertdialog")).filter({ visible: true });
  if (await dialog.first().waitFor({ timeout: 3_000 }).then(() => true, () => false)) await dialog.getByRole("button", { name: /withdraw/i }).click();
  await expect(page.getByText("Withdrawn").first()).toBeVisible({ timeout: SETTLE });
});

test("looking at the First Citizens file prepares nothing", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, ADMIN);
  await page.goto("/payroll/runs");
  const first = page.locator('a[href^="/payroll/runs/c"]').filter({ visible: true }).first();
  await expect(first).toBeAttached({ timeout: SETTLE });
  const id = (await first.getAttribute("href"))!.split("/")[3]!.split("?")[0]!;
  await page.goto(`/payroll/runs/${id}`);
  await expect(page.getByTestId("pay-run-next-step")).toBeVisible({ timeout: SETTLE });
  await shot(page, "pay-run");
  const before = await page.goto(`/payroll/runs/${id}/payments`).then(() => page.getByRole("button", { name: "Prepare payments" }).count());
  await page.goto(`/payroll/runs/${id}/ach`);
  await expect(page.locator("main")).toBeVisible({ timeout: SETTLE });
  await page.goto(`/payroll/runs/${id}/payments`);
  expect(await page.getByRole("button", { name: "Prepare payments" }).count()).toBe(before);
  await shot(page, "payments");
});
