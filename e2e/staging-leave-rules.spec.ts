import { expect, test, type Page } from "playwright/test";

/**
 * Leave rules on STAGING (v0.182.0): the Leave rules page saves both forms,
 * a leave type has its waiting period field, and Leave balances shows the
 * overrides for a person. What it saves, it puts back.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(300_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

test("leave rules: personal leave choice and use-it-or-lose-it save and stick", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/leave/rules");
  await expect(page.getByRole("heading", { name: "Leave rules" }).first()).toBeVisible({ timeout: SETTLE });

  const personal = page.getByTestId("leave-rules-personal-form");
  const always = personal.getByLabel(/Yes, always taken from vacation leave/);
  const asContract = personal.getByLabel(/As set on each contract year/);
  const never = personal.getByLabel(/No, personal leave is separate/);
  const firstMonths = personal.getByLabel(/Only in the first months of a contract/);
  const was = (await always.isChecked())
    ? always
    : (await never.isChecked())
      ? never
      : (await firstMonths.isChecked())
        ? firstMonths
        : asContract;
  const save = () => personal.getByRole("button", { name: "Save personal leave rule" }).click();

  // First months of a contract: months and what happens after are kept.
  await firstMonths.check();
  const box = page.getByTestId("leave-rules-first-months");
  const months = box.getByLabel("Months from the contract start");
  const separate = box.getByLabel(/as its own balance/);
  const stops = box.getByLabel(/can no longer be taken/);
  const monthsWere = await months.inputValue();
  const stopsWas = await stops.isChecked();
  await months.fill(monthsWere === "9" ? "10" : "9");
  await (stopsWas ? separate : stops).check();
  await save();
  await expect(page.getByText("Leave rules saved.")).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(firstMonths).toBeChecked({ timeout: SETTLE });
  await expect(months).toHaveValue(monthsWere === "9" ? "10" : "9");
  await expect(stopsWas ? separate : stops).toBeChecked();
  await months.fill(monthsWere);
  await (stopsWas ? stops : separate).check();
  await save();
  await expect(page.getByText("Leave rules saved.").first()).toBeVisible({ timeout: SETTLE });

  // Any other choice, and back to what it was.
  const other = was === always ? asContract : always;
  await page.reload();
  await other.check();
  await save();
  await expect(page.getByText("Leave rules saved.").first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(other).toBeChecked({ timeout: SETTLE });
  await was.check();
  await save();
  await expect(page.getByText("Leave rules saved.").first()).toBeVisible({ timeout: SETTLE });

  const alerts = page.getByTestId("leave-forfeiture-form");
  const notice = alerts.getByLabel("Start warning (days before it is lost)");
  const days = await notice.inputValue();
  await notice.fill(days === "45" ? "30" : "45");
  await alerts.getByRole("button", { name: "Save use-it-or-lose-it alerts" }).click();
  await expect(page.getByText("Use-or-lose alerts saved.")).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(notice).toHaveValue(days === "45" ? "30" : "45", { timeout: SETTLE });
  await notice.fill(days);
  await alerts.getByRole("button", { name: "Save use-it-or-lose-it alerts" }).click();
  await expect(page.getByText("Use-or-lose alerts saved.").first()).toBeVisible({ timeout: SETTLE });

  // Each leave type's waiting period is changed on the leave type itself.
  await page.getByTestId("leave-rules-waiting").getByRole("button", { name: /^Change/ }).first().click();
  await page.waitForURL(/\/people\/leave\/types\/[^/]+\/edit$/, { timeout: SETTLE });
  await expect(page.getByLabel("Can be taken after (months of the contract)")).toBeVisible({ timeout: SETTLE });
});

test("leave balances show overrides; the profile shows leave they can take", async ({ page }) => {
  await signIn(page);
  await page.goto("/people");
  const firstRow = page.getByRole("table", { name: "People directory" }).locator("tbody tr").first();
  await expect(firstRow).toBeVisible({ timeout: SETTLE });
  const href = await firstRow.getByRole("link").first().getAttribute("href");
  const employeeId = href?.match(/\/people\/employees\/([^/?]+)/)?.[1];
  expect(employeeId).toBeTruthy();

  await page.goto(`/people/leave/balances?employeeId=${employeeId}`);
  const overrides = page.getByTestId("leave-overrides");
  await expect(overrides).toBeVisible({ timeout: SETTLE });
  await expect(overrides.getByRole("button", { name: "Take leave in another contract" })).toBeVisible();
  await overrides.getByRole("button", { name: "Waive the waiting period" }).click();
  await expect(
    overrides.getByTestId("leave-override-waive-form").or(overrides.getByText("No leave type for this person has a waiting period.")),
  ).toBeVisible({ timeout: SETTLE });

  await page.goto(`/people/employees/${employeeId}`);
  await expect(page.locator("main").first()).toBeVisible({ timeout: SETTLE });
  // Current contract year: the same fill bars as My Leave, each saying what can be taken now.
  const leave = page.getByTestId("profile-leave");
  if (await leave.count()) {
    await expect(leave.getByTestId("current-contract-year-leave")).toBeVisible();
    await expect(leave.getByTestId("leave-balance-status").first()).toBeVisible();
  }
});

test("my leave: one Request leave button; each balance says whether it can be applied for", async ({ page }) => {
  await signIn(page);
  await page.goto("/me/leave");
  // People without an employee file are sent back to /me.
  test.skip(!/\/me\/leave$/.test(new URL(page.url()).pathname), "This sign-in has no leave page");
  // The button is a link styled as a button (role "button").
  await expect(page.getByRole("button", { name: "Request leave" })).toHaveCount(1, { timeout: SETTLE });
  const statuses = page.getByTestId("leave-balance-status");
  if (await statuses.count()) {
    await expect(statuses.first()).toBeVisible();
  }
});
