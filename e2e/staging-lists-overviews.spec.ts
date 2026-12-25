import { expect, test, type Page } from "playwright/test";

/**
 * Contracts, Reports, Organisation overview and Resources on STAGING: each
 * says what needs someone first. Nothing is decided, ordered or issued here;
 * the one star pressed is put back.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function shot(page: Page, name: string) {
  await page.waitForTimeout(400);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/lists-${name}.png`, fullPage: true });
}

/** Nothing runs past the side of the page, on a computer or a phone. */
async function expectNoSideScroll(page: Page) {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
}

test("Contracts puts the ones needing a decision first, and one row of filters finds the rest", async ({ page }) => {
  await signIn(page);
  await page.goto("/contracts");
  await expect(page.getByRole("heading", { level: 1, name: "Contracts" })).toBeVisible({ timeout: 30_000 });
  await shot(page, "contracts");
  const decide = page.getByTestId("contracts-to-decide");
  if (await decide.count()) {
    await expect(decide.locator("li").first().getByRole("button").or(decide.locator("li").first().getByRole("link")).first()).toBeVisible();
  }
  const filters = page.getByTestId("contracts-filters");
  await expect(filters.getByRole("link", { name: /^Current \d+$/ })).toHaveAttribute("aria-current", "page");
  await filters.getByRole("searchbox", { name: "Search contracts" }).fill("zzzz-nobody");
  await expect(page).toHaveURL(/q=zzzz-nobody/);
  await expect(page.getByRole("table", { name: "Contracts", exact: true }).locator('tbody a[href*="/contracts/"]')).toHaveCount(0);
  await page.goto("/contracts");
  await page.getByTestId("contracts-filters").getByRole("link", { name: /^Ended \d+$/ }).click();
  await expect(page.getByTestId("contracts-filters").getByRole("link", { name: /^Ended \d+$/ })).toHaveAttribute("aria-current", "page", { timeout: 15_000 });
  await page.goto("/contracts");
  await expectNoSideScroll(page);
  await shot(page, "contracts-phone");
});

test("Reports are found by typing, and a starred one stays in Your favourites", async ({ page }) => {
  await signIn(page);
  await page.goto("/reports");
  const finder = page.getByTestId("reports-finder");
  await expect(finder).toBeVisible({ timeout: 30_000 });
  await shot(page, "reports");

  await finder.getByRole("searchbox", { name: "Search reports" }).fill("sick leave");
  await expect(finder.getByRole("heading", { name: /^\d+ found$/ })).toBeVisible();
  await expect(finder.getByRole("listitem").first()).toBeVisible();
  await finder.getByRole("searchbox", { name: "Search reports" }).fill("");

  // Star the first report in People that is not a favourite yet, reload, and put it back.
  const star = finder.getByTestId("reports-people").locator('button[aria-pressed="false"]').first();
  const label = (await star.getAttribute("aria-label"))!;
  const favourites = finder.getByTestId("reports-favourites");
  const before = await favourites.getByRole("listitem").count();
  await star.click();
  await expect(favourites.getByRole("listitem")).toHaveCount(before + 1);
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(favourites.getByRole("listitem")).toHaveCount(before + 1, { timeout: 30_000 });
  await shot(page, "reports-favourite");
  await favourites.locator('button[aria-pressed="true"]').last().click();
  await expect(favourites.getByRole("listitem")).toHaveCount(before);
  expect(label.length).toBeGreaterThan(0);
  await expectNoSideScroll(page);
  await shot(page, "reports-phone");
});

test("the Organisation overview compares with the month before, and Resources starts with what to order", async ({ page }) => {
  await signIn(page);
  await page.goto("/reports/overview");
  const overview = page.getByTestId("organisation-overview");
  await expect(overview).toBeVisible({ timeout: 30_000 });
  await expect(overview.getByTestId("overview-tile").first()).toContainText(/joined in \w+, (nobody|\d+) left\./);
  await expect(page.getByRole("button", { name: "Download Excel" })).toBeVisible();
  await shot(page, "organisation-overview");
  await expectNoSideScroll(page);
  await shot(page, "organisation-overview-phone");

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/assets/overview");
  await expect(page.getByTestId("resource-overview")).toBeVisible({ timeout: 30_000 });
  await shot(page, "resources");
  await expectNoSideScroll(page);
  await shot(page, "resources-phone");

  // The register's warranty text stays inside its table.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/assets");
  await expect(page.getByRole("heading", { level: 1, name: "Asset register" })).toBeVisible({ timeout: 30_000 });
  const spill = await page.locator("table:visible td").evaluateAll((cells) => cells.filter((cell) => cell.scrollWidth > cell.clientWidth + 1).length);
  expect(spill).toBe(0);
  await shot(page, "asset-register");
});
