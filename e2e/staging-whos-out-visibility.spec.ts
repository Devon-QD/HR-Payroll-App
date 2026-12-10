import { expect, test, type Page } from "playwright/test";

/**
 * Who's Out visibility on STAGING: HR saves the setting; an employee-only
 * login then sees a restricted calendar, while the General Manager (Executive
 * role, "See everyone's leave") sees everyone. Ends on Department, the mode
 * closest to how the calendar worked before.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const GM = process.env.E2E_GM_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD,
  "staging only",
);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
test.describe.configure({ mode: "serial" });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function saveMode(page: Page, mode: string, opts: { peers?: boolean; today?: boolean } = {}) {
  await page.goto("/people/leave/visibility");
  await page.getByTestId(`whos-out-visibility-${mode}`).check();
  await page.getByTestId("whos-out-visibility-peers").setChecked(Boolean(opts.peers));
  await page.getByTestId("whos-out-visibility-today").setChecked(Boolean(opts.today));
  const save = page.getByTestId("whos-out-visibility-save");
  if (await save.isEnabled()) {
    await save.click();
    await expect(page.getByText(/Who's Out visibility saved|No change/).first()).toBeVisible({ timeout: 15_000 });
  }
}

test("HR sees the setting, the roles that see everyone and the reporting-line check", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/people/leave/visibility");
  await expect(page.getByRole("heading", { name: "Who's Out visibility" }).first()).toBeVisible();
  await expect(page.getByTestId("whos-out-visibility-roles")).toContainText("Executive");
  await expect(page.getByTestId("whos-out-visibility-gaps")).toContainText("Positions that report to no one");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/whos-out-visibility-settings.png`, fullPage: true });
  await saveMode(page, "reporting_line", { peers: true, today: true });
  await page.reload();
  await expect(page.getByTestId("whos-out-visibility-reporting_line")).toBeChecked();
  await expect(page.getByTestId("whos-out-visibility-unsaved")).toHaveCount(0);
});

test("an employee sees a restricted calendar; the General Manager sees everyone", async ({ browser }) => {
  const staff = await browser.newPage();
  await signIn(staff, EMPLOYEE);
  await staff.goto("/people/leave/calendar");
  await expect(staff.getByRole("heading", { name: "Who's Out" })).toBeVisible();
  await expect(staff.getByText("Showing the people you can see.")).toBeVisible();
  // Settings are HR only.
  const settings = await staff.goto("/people/leave/visibility");
  expect(settings?.status() === 404 || (await staff.getByText(/not found|no access/i).count()) > 0).toBe(true);
  if (SHOTS) {
    await staff.goto("/people/leave/calendar");
    await staff.screenshot({ path: `${SHOTS}/whos-out-visibility-employee.png`, fullPage: true });
  }
  await staff.close();

  if (GM) {
    const gm = await browser.newPage();
    await signIn(gm, GM);
    await gm.goto("/people/leave/calendar");
    await expect(gm.getByRole("heading", { name: "Who's Out" })).toBeVisible();
    await expect(gm.getByText("Showing the people you can see.")).toHaveCount(0);
    await gm.close();
  }
});

test("ends on Department, closest to before", async ({ page }) => {
  await signIn(page, ADMIN);
  await saveMode(page, "department");
  await page.reload();
  await expect(page.getByTestId("whos-out-visibility-department")).toBeChecked();
});
