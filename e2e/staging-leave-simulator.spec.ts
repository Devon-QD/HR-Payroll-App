import { expect, test, type Page } from "playwright/test";

/** Trying a leave policy, on STAGING (Leave Policy Studio, step 7). It saves nothing, so there is nothing to put back. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE_ID = process.env.E2E_EMPLOYEE_ID ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE_ID || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, actionTimeout: 30_000, viewport: { width: 1440, height: 900 } });
test.setTimeout(180_000);

const picture = (page: Page, name: string) => page.screenshot({ path: `/out/simulator-${name}.png`, fullPage: true });

test("HR tries leave on a person and on a made-up one, and no balance changes", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });

  const balances = async () => {
    await page.goto(`/people/leave/balances?employeeId=${EMPLOYEE_ID}`);
    await expect(page.getByTestId("recognised-service")).toBeVisible({ timeout: SETTLE });
    return page.getByRole("main").innerText();
  };
  const before = await balances();

  await page.goto("/people/leave/simulator");
  const form = page.getByTestId("leave-simulator");
  const result = page.getByTestId("leave-simulation-result");
  const vacation = await form.getByRole("combobox", { name: "Leave", exact: true }).locator("option", { hasText: /vacation|annual/i }).first().getAttribute("value");
  await form.getByRole("combobox", { name: "Person", exact: true }).selectOption(EMPLOYEE_ID);
  await form.getByRole("combobox", { name: "Leave", exact: true }).selectOption(vacation!);
  await form.getByRole("textbox", { name: "First day", exact: true }).fill("2027-05-03");
  await form.getByRole("textbox", { name: "Last day", exact: true }).fill("2027-05-07");
  await form.getByRole("button", { name: "Try it" }).click();
  await expect(result).toContainText("nothing was saved", { timeout: SETTLE });
  await expect(result).toContainText("Days given to");
  await expect(page.getByTestId("simulation-route").getByRole("listitem").first()).toBeVisible();
  await expect(page.getByTestId("simulation-reasons")).toContainText("Employment terms");
  await picture(page, "person");

  await form.getByLabel("A made-up person").check();
  await form.getByLabel("Contract starts").fill("2026-06-01");
  await form.getByLabel(/^Contract ends/).fill("2027-04-30");
  await form.getByLabel("Monthly salary").fill("6000");
  await form.getByRole("button", { name: "Try it" }).click();
  await expect(result).toContainText("This request would be refused", { timeout: SETTLE });
  await expect(page.getByTestId("simulation-problems")).toContainText("contract period");
  await picture(page, "made-up");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "no sideways scroll").toBeLessThanOrEqual(0);
  await picture(page, "phone");
  await page.setViewportSize({ width: 1440, height: 900 });

  expect(await balances()).toBe(before);
  expect(errors).toEqual([]);
});
