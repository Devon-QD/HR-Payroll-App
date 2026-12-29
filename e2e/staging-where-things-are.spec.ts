import { expect, test, type Page } from "playwright/test";

/**
 * Where things are, on STAGING: the register by place, person and department
 * adds up to the list; an asset is marked as seen; a place is checked, and
 * something recorded elsewhere is moved there.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });
test.setTimeout(120_000);

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/where-${name}.png`, fullPage: true });
};
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
});

test("each way of showing the register adds up to the same total", async ({ page }) => {
  await page.goto("/assets?part=equipment");
  const all = page.getByTestId("asset-count-filters").getByRole("link", { name: /^Equipment \d+/ });
  const total = Number((await all.getAttribute("aria-label"))!.replace(/\D/g, ""));
  expect(total).toBeGreaterThan(0);
  for (const by of ["Place", "Person", "Department"]) {
    await page.getByTestId("asset-show-by").getByRole("link", { name: by }).click();
    await expect(page.getByTestId("asset-show-by").getByRole("link", { name: by })).toHaveAttribute("aria-current", "page", { timeout: 15_000 });
    const counts = page.getByTestId("asset-group-count");
    await expect(counts.first()).toBeVisible();
    const sum = (await counts.allTextContents()).reduce((n, text) => n + Number(text), 0);
    expect(sum, by).toBe(total);
    await shot(page, by.toLowerCase());
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
  await shot(page, "phone");
});

test("I have seen it, then a check of a place that moves a stray", async ({ page }) => {
  await page.goto("/assets?status=AVAILABLE");
  const row = page.locator('a[href*="asset="]').filter({ visible: true }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  const id = new URL(`https://x${await row.getAttribute("href")}`).searchParams.get("asset")!;
  await page.goto(`/assets/${id}`);
  const seen = page.getByTestId("last-seen");
  await expect(async () => {
    await seen.getByRole("button", { name: "I have seen it" }).click({ timeout: 2_000 });
    await expect(seen).toContainText("· seen", { timeout: 4_000 });
  }).toPass({ timeout: 25_000 });
  const number = (await page.title()).match(/AST\s?-\s?\d+/)?.[0]?.replace(/\s/g, "") ?? (await page.locator("body").innerText()).match(/AST\s?-\s?\d+/)![0].replace(/\s/g, "");

  // A place that does not have it.
  await page.goto(`/assets/${id}/edit`);
  const select = page.locator('select[name="locationId"]').first();
  const now = await select.inputValue();
  const places = await select.locator('option:not([value=""])').evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value));
  const other = places.find((value) => value !== now)!;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/assets/locations/${other}`);
  await page.getByRole("link", { name: "Check this place" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Check / })).toBeVisible({ timeout: 15_000 });
  const check = page.getByTestId("place-check");
  const box = check.getByLabel("Scan or type a tag or asset number");
  await expect(async () => {
    await box.fill(number);
    await box.press("Enter");
    await expect(check.getByTestId("place-check-extras")).toContainText(number, { timeout: 5_000 });
  }).toPass({ timeout: 25_000 });
  await expect(check.getByRole("checkbox", { name: /from now on$/ })).toBeChecked();
  await fits(page);
  await shot(page, "check-phone");
  await check.getByRole("button", { name: "Save what I saw" }).click();
  await expect(page.getByText("Saved. 1 seen, 1 moved here.").first()).toBeVisible({ timeout: 15_000 });
  await expect(check.getByTestId("place-check-item").filter({ hasText: number })).toBeVisible({ timeout: 15_000 });

  await page.goto(`/assets/${id}?section=custody`);
  await expect(page.getByTestId("asset-place-move").first()).toContainText(/Moved to|Placed at/); // "Placed at" when it had no place before
});
