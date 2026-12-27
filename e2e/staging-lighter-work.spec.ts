import { expect, test, type Page } from "playwright/test";

/**
 * Lighter work for managers and HR, on STAGING: the contract form in parts,
 * the leaving dates explained, and who is away on the team page. It only
 * looks: no contract, leaver or leave is saved.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
/** Has people reporting to them. */
const MANAGER = process.env.E2E_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const EMPLOYEE_ID = process.env.E2E_EMPLOYEE_ID ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD || !EMPLOYEE_ID, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page, email = ADMIN) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/lighter-${name}.png`, fullPage: true });
};

test("a new contract goes part by part, points at what is missing, and ends with a check", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto(`/people/employees/${EMPLOYEE_ID}/contracts/new`);
  const next = page.getByRole("button", { name: "Next", exact: true });
  const salary = page.locator("#baseSalary");
  await expect(next).toBeVisible({ timeout: SETTLE });
  await expect(salary).toBeHidden();
  await shot(page, "contract-1-job");
  // The page may still be hydrating: press until the next part opens.
  await expect(async () => {
    if (!(await salary.isVisible())) await next.click();
    await expect(salary).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: SETTLE });
  // Without a salary it stays here.
  await salary.fill("");
  await next.click();
  await expect(salary).toBeVisible();
  await expect(salary).toBeFocused();
  await salary.fill("5000");
  await shot(page, "contract-2-pay");
  await next.click();
  await expect(page.getByRole("heading", { name: "Leave entitlement" })).toBeVisible();
  await shot(page, "contract-3-leave");
  await next.click();
  const check = page.getByTestId("contract-check");
  await expect(check).toContainText("5,000.00");
  await expect(page.getByRole("button", { name: "Save & activate" })).toBeVisible();
  await shot(page, "contract-4-check");
  await check.getByRole("button", { name: "Change base salary" }).click();
  await expect(salary).toHaveValue("5000");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await shot(page, "contract-2-pay-phone");
});

test("the leaving dates say what each is, and speak up when out of order", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  await page.goto(`/people/employees/${EMPLOYEE_ID}`);
  const dialog = page.getByRole("dialog");
  await expect(async () => {
    await page.getByRole("button", { name: "Employee actions" }).click();
    await page.getByRole("menuitem", { name: "Start leaving process" }).click({ timeout: 2_000 });
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: SETTLE });
  await expect(dialog).toContainText("The last day they come to work.");
  await dialog.getByLabel("Last working day").fill("2027-02-01");
  await dialog.getByLabel("Employment ends on").fill("2027-01-15");
  await expect(dialog.getByTestId("leaver-dates-check")).toContainText("Employment ends before the last working day");
  await shot(page, "leaver-dates");
});

test("the team page says who is away", async ({ page }) => {
  test.skip(!MANAGER, "nobody has a team on this copy");
  await signIn(page, MANAGER);
  await page.goto("/me/team");
  const away = page.getByTestId("team-away");
  await expect(away).toBeVisible({ timeout: SETTLE });
  await expect(away).toContainText("Today");
  await expect(away).toContainText("Next 30 days");
  await shot(page, "team-away");
});
