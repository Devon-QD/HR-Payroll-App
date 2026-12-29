import { expect, test, type Page } from "playwright/test";

/** People and usage, and Activity, on STAGING: who has what, what was used, and everything that happened. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/people-activity-${name}.png` });
};
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

test("who has what, what was used, and everything that happened", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/assets/people");
  await expect(heading(page, "People and usage")).toBeVisible({ timeout: 30_000 });
  const people = page.getByTestId("people-holding").getByRole("listitem");
  await expect(people.first()).toBeVisible();
  const name = (await people.first().getByRole("link").first().textContent())!.trim();
  await shot(page, "people");
  await page.getByLabel("Find a person").fill(name);
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page).toHaveURL(/q=/);
  await expect(people.first()).toContainText(name);
  await people.first().getByRole("link", { name }).click();
  await expect(heading(page, name)).toBeVisible({ timeout: 20_000 });

  await page.goto("/assets/people?view=usage&period=all");
  await expect(page.getByTestId("supplies-used")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "By department" })).toBeVisible();
  await shot(page, "usage");

  // The old address opens the tab.
  await page.goto("/assets/departments");
  await expect(page).toHaveURL(/\/assets\/people\?view=departments$/);
  await expect(page.getByTestId("department-tree").first()).toBeVisible({ timeout: 20_000 });

  await page.goto("/assets/activity?from=2026-01-01");
  await expect(heading(page, "Activity")).toBeVisible({ timeout: 30_000 });
  const events = page.getByTestId("history-event");
  await expect(events.first()).toBeVisible();
  await shot(page, "activity");
  // One press narrows it to one kind, without a new page.
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Given and returned" }).click();
  expect(new Set(await events.evaluateAll((rows) => rows.map((row) => row.getAttribute("data-group"))))).toEqual(new Set(["hands"]));
  const excel = await page.request.get("/assets/activity/export?from=2026-01-01&format=xlsx");
  expect(excel.status()).toBe(200);
  expect(excel.headers()["content-type"]).toContain("spreadsheetml");

  await page.goto("/assets/inventory/movements?type=RECEIPT");
  await expect(page).toHaveURL(/\/assets\/activity\?view=supplies&type=RECEIPT$/);
  await expect(page.getByRole("table", { name: "Stock movements" })).toBeVisible({ timeout: 20_000 });

  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, view] of [["/assets/people", "people"], ["/assets/people?view=usage&period=all", "usage"], ["/assets/activity?from=2026-01-01", "activity"]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 20_000 });
    await fits(page);
    await shot(page, `${view}-phone`);
  }
});
