import { expect, test, type Page } from "playwright/test";

/**
 * Contract continuity, on STAGING (Leave Policy Studio, step 5): HR chooses
 * where service starts and how long a break can be, and counts earlier
 * service for one person. Both are put back after.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE_ID = process.env.E2E_EMPLOYEE_ID ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE_ID || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, actionTimeout: 30_000, viewport: { width: 1440, height: 900 } });
test.setTimeout(180_000);

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

const picture = (page: Page, name: string) => page.screenshot({ path: `/out/continuity-${name}.png`, fullPage: true });

test("HR chooses where service starts, and counts earlier service for one person", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, ADMIN);

  await page.goto("/people/leave/year");
  const form = page.getByTestId("leave-counting-form");
  const from = form.getByTestId("leave-service-from");
  const longest = form.getByLabel(/^Longest break/);
  const save = form.getByRole("button", { name: "Save" });
  await expect(from.getByLabel(/^From the hire date/)).toBeChecked({ timeout: SETTLE });
  await expect(longest).toHaveValue("0");
  await from.getByLabel(/^Across contracts/).check();
  await longest.fill("30");
  await picture(page, "settings");
  await save.click();
  await expect(save).toBeDisabled({ timeout: SETTLE });
  await page.reload();
  await expect(from.getByLabel(/^Across contracts/)).toBeChecked({ timeout: SETTLE });
  await expect(longest).toHaveValue("30");

  const balances = `/people/leave/balances?employeeId=${EMPLOYEE_ID}`;
  await page.goto(balances);
  const panel = page.getByTestId("recognised-service");
  await expect(panel).toContainText("across contracts that follow each other", { timeout: SETTLE });
  const before = await panel.getByTestId("service-counts-from").innerText();
  await panel.getByRole("button", { name: "Count earlier service" }).click();
  await panel.getByLabel("Service counts from").fill("2015-03-02");
  await panel.getByLabel("Reason").fill("Earlier service at the ministry");
  await panel.getByLabel("Authority").fill("Browser test");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(panel.getByTestId("service-counts-from")).toContainText("2015", { timeout: SETTLE });
  await expect(panel).toContainText("Set by HR for this person");
  await panel.scrollIntoViewIfNeeded();
  await picture(page, "person");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "no sideways scroll").toBeLessThanOrEqual(0);
  await picture(page, "phone");
  await page.setViewportSize({ width: 1440, height: 900 });
  await panel.getByRole("button", { name: "Stop counting it" }).click();
  await expect(panel.getByTestId("service-counts-from")).toHaveText(before, { timeout: SETTLE });
  await expect(panel).toContainText("stopped");

  await page.goto("/people/leave/year");
  await from.getByLabel(/^From the hire date/).check();
  await longest.fill("0");
  await save.click();
  await expect(save).toBeDisabled({ timeout: SETTLE });

  await page.goto("/people/leave/types/new");
  await expect(page.getByLabel("Unused leave also carries into a renewed contract")).not.toBeChecked({ timeout: SETTLE });
  expect(errors).toEqual([]);
});
