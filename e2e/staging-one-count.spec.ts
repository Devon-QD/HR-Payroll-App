import { expect, test, type Page } from "playwright/test";

/**
 * One Count list on STAGING: what is due, by register, each line opening the
 * count that fits it; and how often is chosen on the register.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.setTimeout(150_000);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000 });

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/one-count-${name}.png`, fullPage: true });
};

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
});

test("one list says what to count, and each line opens the right count", async ({ page }) => {
  await page.goto("/assets/overview");
  await page.getByTestId("overview-quick-actions").getByRole("button", { name: "Count", exact: true }).click();
  await page.waitForURL(/\/assets\/count/);
  const list = page.getByTestId("count-list");
  await expect(list.getByTestId("count-row").first()).toBeVisible({ timeout: 15_000 });
  await shot(page, "list");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "list-phone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });

  const supplies = list.getByTestId("count-row").filter({ hasText: /ICT: supplies/ });
  await supplies.getByRole("button", { name: /^Start ICT/ }).click();
  await page.waitForURL(/count\?view=supplies&register=/);
  const start = page.getByTestId("start-count");
  await expect(start.locator("#count-title")).toHaveValue(/^ICT count/, { timeout: 15_000 });
  expect(await start.locator('input[name="categoryIds"]:checked').count()).toBeGreaterThan(0);
  await shot(page, "supplies");
});

test("how often is chosen on the register, and never takes it off the list", async ({ page }) => {
  const panel = page.getByTestId("register-access-panel");
  const choose = async (label: string) => {
    await page.goto("/assets/access");
    const card = page.getByTestId("register-access-card").filter({ has: page.getByRole("heading", { name: "ICT", exact: true }) });
    await expect(async () => {
      await card.getByRole("button", { name: /who manages/ }).click({ timeout: 2_000 });
      await expect(panel).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await panel.getByLabel("How often to count equipment", { exact: true }).selectOption({ label });
    if (label === "Never") await shot(page, "how-often");
    await panel.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Saved what belongs to ICT.").first()).toBeVisible({ timeout: 15_000 });
    await page.goto("/assets/count");
    await expect(page.getByRole("heading", { level: 1, name: "Count" })).toBeVisible({ timeout: 15_000 });
  };
  const equipment = page.getByTestId("count-row").filter({ hasText: /ICT: equipment/ });
  await choose("Never");
  await expect(equipment).toHaveCount(0);
  await choose("Every year");
  await expect(equipment).toHaveCount(1);
  await expect(equipment).toContainText("Every year");
});
