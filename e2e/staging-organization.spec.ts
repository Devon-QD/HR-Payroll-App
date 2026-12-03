import { expect, test, type Page } from "playwright/test";

/**
 * Organization page on STAGING: tabs, clickable tiles, the position panel
 * with per-person reporting and manager cover ("next in line"), and the old
 * edit places now pointing here. Sets a cover and removes it again.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE_MS = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE_MS });
}

/** Tabs (the people area can briefly keep a second copy of the page). */
function tab(page: Page, name: string) {
  return page.getByTestId(`org-tab-${name}`).filter({ visible: true }).first();
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test("tabs, tiles and the position panel", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/structure");
  await expect(tab(page, "chart")).toHaveAttribute("aria-selected", "true", { timeout: SETTLE_MS });
  await shot(page, "org-chart");

  // A tile opens the matching tab.
  await page.getByRole("button", { name: /^No manager set:/ }).click();
  await expect(tab(page, "attention")).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/tab=attention/);
  await shot(page, "org-attention");

  await tab(page, "structure").click();
  await expect(page).toHaveURL(/tab=structure/);
  // The Board's seats have no reporting line; pick a staff department.
  const department = page
    .locator('[role="tabpanel"] button')
    .filter({ hasText: /(?:^|\D)[1-9]\d* positions? ·/ })
    .filter({ hasNotText: /board/i })
    .first();
  await department.click();
  await expect(page.getByTestId("org-department")).toBeVisible();
  await page.getByTestId("org-department").locator("ul button").first().click();
  const panel = page.getByTestId("org-position-details");
  await expect(panel).toBeVisible({ timeout: SETTLE_MS });
  await expect(panel.getByRole("heading", { name: "Reports to" })).toBeVisible();
  await expect(page).toHaveURL(/position=/);
  await shot(page, "org-position-panel");

  // Search on the chart opens the panel for the match.
  await page.keyboard.press("Escape");
  await tab(page, "chart").click();
  const search = page.getByLabel("Find a position or person");
  await search.fill("manager");
  await search.press("Enter");
  await expect(page.getByTestId("org-position-details")).toBeVisible({ timeout: SETTLE_MS });
});

test("set and remove a manager's next in line", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/structure?tab=attention");
  await expect(tab(page, "attention")).toHaveAttribute("aria-selected", "true", { timeout: SETTLE_MS });
  const setButton = page.getByRole("button", { name: "Set next in line" }).first();
  test.skip(!(await setButton.count()), "every manager already has a next in line");
  await setButton.click();

  const cover = page.getByTestId("org-cover").first();
  await expect(cover).toBeVisible({ timeout: SETTLE_MS });
  const select = cover.getByRole("combobox", { name: /Next in line when/ });
  const options = await select.locator("option").allInnerTexts();
  const choice = options.find((label) => label && !label.startsWith("Not set"));
  expect(choice, "someone to choose as cover").toBeTruthy();
  await select.selectOption({ label: choice! });
  await cover.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/now covers for/)).toBeVisible({ timeout: SETTLE_MS });

  const coverName = choice!.split(" · ")[0]!;
  const route = page.getByTestId("org-cover-route").first();
  await expect(route).toContainText(coverName, { timeout: SETTLE_MS });
  await shot(page, "org-cover-set");

  // Shown read-only on the routing settings page, with no add buttons there.
  await page.goto("/people/leave/workflow/routing");
  await expect(page.getByRole("table", { name: "Next in line and hand-overs" })).toContainText(coverName, { timeout: SETTLE_MS });
  await expect(page.getByRole("button", { name: /Add delegation|Add override/ })).toHaveCount(0);

  // Remove it again.
  await page.goBack();
  const again = page.getByTestId("org-cover").filter({ hasText: coverName }).first();
  await expect(again).toBeVisible({ timeout: SETTLE_MS });
  await again.getByRole("combobox", { name: /Next in line when/ }).selectOption({ value: "" });
  await again.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText(/Cover for .* removed/)).toBeVisible({ timeout: SETTLE_MS });
});

test("old links land on the Organization page", async ({ page }) => {
  await signIn(page);
  for (const path of ["/people/structure/departments", "/people/structure/positions"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/people\/structure\?tab=structure/);
    await expect(tab(page, "structure")).toHaveAttribute("aria-selected", "true", { timeout: SETTLE_MS });
  }
  await page.goto("/people/leave/approvals");
  await expect(page.getByRole("button", { name: /Delegate my approvals/ })).toHaveCount(0);
});

test("phone width: no sideways scrolling, panel fits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto("/people/structure?tab=structure");
  await expect(tab(page, "structure")).toHaveAttribute("aria-selected", "true", { timeout: SETTLE_MS });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await tab(page, "chart").click();
  const chartOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(chartOverflow).toBeLessThanOrEqual(1);
  await shot(page, "org-phone");
});
