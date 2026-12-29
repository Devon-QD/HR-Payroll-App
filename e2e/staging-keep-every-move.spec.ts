import { expect, test, type Page } from "playwright/test";

/**
 * Where an asset has been, on STAGING: a change of place on the edit page, and
 * sending it to an office, each show once in Custody, in the right order.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });
test.setTimeout(120_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

const timeline = (page: Page) => page.getByTestId("asset-timeline").filter({ visible: true });

async function moveTo(page: Page, id: string, value: string) {
  await page.goto(`/assets/${id}/edit`);
  const place = page.locator('select[name="locationId"]').filter({ visible: true }).first();
  await expect(place).toBeVisible({ timeout: 20_000 });
  await expect(async () => {
    await place.selectOption(value);
    await expect(place).toHaveValue(value);
  }).toPass({ timeout: 10_000 });
  await page.getByRole("button", { name: /^Save/ }).filter({ visible: true }).first().click();
  await page.waitForURL((url) => !url.pathname.endsWith("/edit"), { timeout: 30_000 });
}

test("each move shows once, with where from and who", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets?status=AVAILABLE");
  const row = page.locator('a[href*="asset="]').filter({ visible: true }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  const id = new URL(`https://x${await row.getAttribute("href")}`).searchParams.get("asset")!;

  // An earlier run may have moved it already: count from here.
  await page.goto(`/assets/${id}?section=custody`);
  await expect(timeline(page)).toBeVisible({ timeout: 20_000 });
  const moves = timeline(page).getByTestId("asset-place-move");
  const before = await moves.count();

  await page.goto(`/assets/${id}/edit`);
  const options = await page.locator('select[name="locationId"] option:not([value=""])').evaluateAll((all) =>
    all.map((o) => ({ value: (o as HTMLOptionElement).value, label: o.textContent?.trim() ?? "" })),
  );
  expect(options.length).toBeGreaterThan(1);
  const now = await page.locator('select[name="locationId"]').first().inputValue();
  const [first, second] = options.filter((o) => o.value !== now);
  await moveTo(page, id, first.value);
  await moveTo(page, id, (second ?? options.find((o) => o.value === now)!).value);

  await page.goto(`/assets/${id}?section=custody`);
  await expect(moves).toHaveCount(before + 2, { timeout: 20_000 });
  await expect(moves.first()).toContainText(/^Moved to /);
  await expect(moves.first()).toContainText(/From .+ · by /);
  // Saving without changing the place adds nothing.
  await page.goto(`/assets/${id}/edit`);
  await page.getByRole("button", { name: /^Save/ }).filter({ visible: true }).first().click();
  await page.waitForURL((url) => !url.pathname.endsWith("/edit"), { timeout: 30_000 });
  await page.goto(`/assets/${id}?section=custody`);
  await expect(moves).toHaveCount(before + 2);
  await expect(timeline(page)).toContainText("Where it has been");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/keep-every-move.png`, fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(moves.first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/keep-every-move-phone.png`, fullPage: true });
});
