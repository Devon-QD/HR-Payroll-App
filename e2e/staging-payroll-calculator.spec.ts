import { expect, test, type Page } from "playwright/test";

/**
 * Payroll Calculator on STAGING, read-only: the three calculations, the TD1
 * switch, changing month without losing inputs, and a phone-width layout.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "/out";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

const results = (page: Page) => page.getByRole("region", { name: "Calculation results" });
const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${SHOTS}/calculator-${name}.png`, fullPage: true });

test("calculates net pay, the salary for a net amount, and employer cost", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/payroll/calculator?month=2027-01");
  await page.getByLabel("Basic salary (monthly)").fill("18,000");
  await expect(results(page)).toContainText("14,691.07", { timeout: SETTLE });
  await expect(results(page)).toContainText("2,472.73");
  await results(page).getByText("How PAYE is worked out").click();
  await expect(results(page)).toContainText("90,000.00");
  await shot(page, "gross");

  await page.getByLabel("TD1 on file for 2027").uncheck();
  await expect(results(page)).toContainText("4,500.00");
  await page.getByLabel("TD1 on file for 2027").check();

  await page.getByLabel("Pay month").selectOption("2027-03");
  await expect(results(page)).toContainText("March 2027", { timeout: SETTLE });
  await expect(page.getByLabel("Basic salary (monthly)")).toHaveValue("18,000");
  await expect(results(page)).toContainText("1,004.00");
  await page.getByLabel("Pay month").selectOption("2027-01");
  await expect(results(page)).toContainText("January 2027", { timeout: SETTLE });

  await page.getByRole("button", { name: "Net to gross" }).click();
  await page.getByLabel("Take-home pay wanted (monthly)").fill("14691.07");
  await expect(results(page)).toContainText("Basic salary needed");
  await expect(results(page)).toContainText("18,000.00");
  await shot(page, "net");

  await page.getByRole("button", { name: "Employer cost" }).click();
  await page.getByLabel("Gratuity (% of basic salary)").fill("20");
  await expect(results(page)).toContainText("3,600.00");
  await expect(results(page)).toContainText("1,606.40");
  await shot(page, "employer");

  await page.getByLabel("Basic salary (monthly)").fill("-5");
  await expect(page.getByText(/Enter an amount from 0/)).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByLabel("Basic salary (monthly)")).toHaveValue("");
});

test("works out a year with a previous employer, and keeps the other calculations", async ({ page }) => {
  const writes: string[] = [];
  await signIn(page, ADMIN);
  await page.goto("/payroll/calculator?month=2027-01");
  await page.getByLabel("Basic salary (monthly)").fill("18,000");
  page.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes("/payroll")) writes.push(request.url());
  });
  await page.getByRole("button", { name: "Full year" }).click();
  const first = page.getByRole("group", { name: "Period 1" });
  const second = page.getByRole("group", { name: "Period 2" });
  await first.getByLabel("Basic salary (monthly)").fill("10,300");
  await second.getByLabel("Basic salary (monthly)").fill("18,000");
  await expect(results(page)).toContainText("18,378.43", { timeout: SETTLE });
  await expect(results(page)).toContainText("Earlier PAYE is not known");
  await shot(page, "year-unknown-paye");

  await first.getByLabel("PAYE deducted (total)").fill("3,542.10");
  await expect(results(page)).toContainText("14,836.33");
  await expect(results(page)).toContainText("2,472.72");
  await expect(results(page)).toContainText("The last month is");
  await expect(results(page)).toContainText("597.73");
  await results(page).getByText("How the year's tax is worked out").click();
  await expect(results(page)).toContainText("73,513.72");
  const breakdown = page.getByRole("region", { name: "Annual breakdown" });
  await expect(breakdown).toContainText("Jan to Jun");
  await expect(breakdown.locator("tbody tr")).toHaveCount(7);
  const hidden = await breakdown
    .getByRole("group", { name: /Breakdown table/ })
    .evaluate((element) => {
      const table = element.querySelector("table")!;
      return table.getBoundingClientRect().right - element.getBoundingClientRect().right;
    });
  expect(hidden, "Net pay is in view at desktop width").toBeLessThanOrEqual(1);
  await shot(page, "year");
  await breakdown.getByLabel("Show all columns").check();
  await expect(breakdown).toContainText("169,800.00");
  await shot(page, "year-all-columns");

  await page.getByRole("button", { name: "Duplicate period 2" }).click();
  await expect(results(page)).toContainText("counted twice");
  await page.getByRole("button", { name: "Remove period 3" }).click();
  await page.getByLabel("Situation").selectOption({ label: "Joined, no earlier pay" });
  await expect(second).toHaveCount(0);
  await expect(results(page)).toContainText("3,586.36");

  await page.getByLabel("Income year").selectOption("2026");
  await expect(results(page)).toContainText("Estimated income tax · 2026", { timeout: SETTLE });
  await page.getByLabel("Income year").selectOption("2027");
  await expect(results(page)).toContainText("Estimated income tax · 2027", { timeout: SETTLE });

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await shot(page, "year-phone");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await shot(page, "year-dark");

  await page.getByRole("button", { name: "Gross to net" }).click();
  await expect(page.getByLabel("Basic salary (monthly)")).toHaveValue("18,000");
  await expect(results(page)).toContainText("14,691.07");
  expect(writes).toEqual([]);
});

test("has rates for every month of last year, this year and next year", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, ADMIN);
  await page.goto("/payroll/calculator?month=2025-08");
  await page.getByLabel("Basic salary (monthly)").fill("18,000");
  // NIS at 13.2%: 138.10 x 4 Mondays.
  await expect(results(page)).toContainText("552.40", { timeout: SETTLE });
  await expect(results(page)).toContainText("2,520.27");
  await expect(results(page)).toContainText("14,894.33");
  await shot(page, "august-2025");
  const months = page.getByLabel("Pay month").locator("option");
  const values = await months.evaluateAll((els) => els.map((el) => (el as HTMLOptionElement).value));
  expect(values).toHaveLength(36);
  for (const value of values) {
    await page.goto(`/payroll/calculator?month=${value}`);
    await expect(page.getByLabel("Basic salary (monthly)")).toBeVisible();
    await expect(page.getByText(/^No .* rates for /), value).toHaveCount(0);
  }
});

test("fits a phone and stays readable in dark mode", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/payroll/calculator?month=2027-01");
  await page.getByLabel("Basic salary (monthly)").fill("13600");
  await expect(results(page)).toContainText("11,391.07", { timeout: SETTLE });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await shot(page, "phone");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await shot(page, "dark");
});

test("is closed to an employee without payroll access", async ({ page }) => {
  test.skip(!EMPLOYEE, "no employee login");
  await signIn(page, EMPLOYEE);
  await page.goto("/payroll/calculator");
  await expect(page.getByLabel("Basic salary (monthly)")).toHaveCount(0);
});
