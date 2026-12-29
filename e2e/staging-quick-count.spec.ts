import { expect, test, type Page } from "playwright/test";

/**
 * Quick count on STAGING: a kind of stock staff just take, received, counted by
 * one person on a phone, and what went missing shown as used in the report.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const STAMP = Date.now().toString(36);
const KIND = `E2E stationery ${STAMP}`;
const PENS = `E2E blue pens ${STAMP}`;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, actionTimeout: 15_000 });
test.setTimeout(120_000);

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/quick-count-${name}.png`, fullPage: true });
};

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("pens: set to staff just take it, received, then counted in one save", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets/inventory/settings");
  const add = page.locator("form").filter({ has: page.locator('input[name="name"]') }).filter({ has: page.getByRole("button", { name: /^Add/ }) }).last();
  await add.locator('input[name="name"]').fill(KIND);
  await add.getByLabel("Given out").selectOption({ label: "Staff just take it" });
  await add.getByRole("button", { name: /Add/ }).click();
  const saved = page.locator("form").filter({ has: page.locator(`input[name="name"][value="${KIND}"]`) });
  await expect(saved.getByLabel("Given out")).toHaveValue("SELF_SERVE", { timeout: 15_000 });
  await shot(page, "settings");

  await page.goto("/assets/inventory/items/new");
  await page.locator("#item-name").fill(PENS);
  await page.locator("#item-category").selectOption((await page.locator("#item-category option", { hasText: KIND }).first().getAttribute("value"))!);
  await page.getByRole("button", { name: "Add item" }).click();
  await page.waitForURL(/\/assets\/inventory\/items\/(?!new)[^/?]+$/, { timeout: 30_000 });

  await page.goto("/assets/inventory/quick?mode=receive");
  const quick = page.getByTestId("quick-stock");
  await expect(quick.getByRole("tab", { name: "Receive in" })).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
  await quick.locator("#quick-search").fill(PENS);
  await expect(quick.getByTestId("quick-item").first()).toContainText(PENS);
  await quick.locator("#quick-search").press("Enter");
  await quick.getByTestId("quick-ticket").getByLabel(`Quantity of ${PENS}`).fill("40");
  await quick.getByTestId("quick-post").click();
  await expect(page.getByText(/^Received: /).first()).toBeVisible({ timeout: 30_000 });

  await page.goto("/assets/inventory/stocktakes");
  await page.getByRole("button", { name: "Quick count" }).filter({ visible: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Quick count" })).toBeVisible({ timeout: 15_000 });
  const row = page.getByTestId("quick-count-item").filter({ hasText: PENS });
  const save = page.getByTestId("quick-count").getByRole("button", { name: /^Save/ });
  await expect(save).toBeDisabled();
  await row.getByLabel(new RegExp(PENS)).fill("30");
  await expect(row).toContainText("10 used");
  await shot(page, "sheet");
  await save.click();
  await expect(page.getByText("Counted 1 item: 1 used some.").first()).toBeVisible({ timeout: 15_000 });
  await expect(row).toContainText(/Was 30 /);

  // The same thing on a phone, with nothing hanging off the side.
  await page.setViewportSize({ width: 390, height: 844 });
  await row.getByLabel(new RegExp(PENS)).fill("0");
  await expect(row).toContainText("30 used");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await shot(page, "phone");
});

test("what went missing is use in the report, and the count is kept", async ({ page }) => {
  await signIn(page);
  await page.goto("/reports/assets/consumption");
  await expect(page.getByText(PENS).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  await page.goto("/assets/inventory/stocktakes");
  await page.getByRole("link", { name: /^Open CNT-/ }).filter({ visible: true }).first().click();
  await expect(page.getByText("Stock was set to the count by").first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("link", { name: /^ISS-/ }).first().click();
  await expect(page.getByText("Staff, taken as needed").first()).toBeVisible({ timeout: 15_000 });
});
