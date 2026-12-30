import { expect, test, type Page } from "playwright/test";

/** One side panel on STAGING: the same for equipment and supplies, and a supply is given out, added, counted and moved from it. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/side-panel-${name}.png` });
};
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

test("a supply is added, given out and counted without leaving the list", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  // A new item of its own, so no other count or order is touched.
  const name = `E2E panel ${Date.now().toString(36)}`;
  await page.goto("/assets/inventory/items/new");
  await page.locator("#item-name").fill(name);
  await page.locator("#item-category").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Add item" }).click();
  await page.waitForURL(/\/assets\/inventory\/items\/(?!new)[^/?]+$/, { timeout: 30_000 });
  const id = page.url().split("/").pop()!;

  await page.goto(`/assets?item=${id}`);
  const panel = page.getByTestId("inventory-inspection").filter({ visible: true });
  const actions = panel.getByTestId("item-actions");
  const dialog = page.getByRole("dialog");
  await expect(panel.getByRole("heading", { name })).toBeVisible({ timeout: 30_000 });
  // Nothing is left, so it cannot be given out or moved yet.
  await expect(actions.getByRole("button", { name: "Give out" })).toHaveCount(0);

  await actions.getByRole("button", { name: "Add stock" }).click();
  await dialog.getByLabel("How many?").fill("10");
  await shot(page, "add");
  await dialog.getByRole("button", { name: "Add to stock" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  await expect(panel.locator("dd").first()).toHaveText(/^10 /);
  await expect(page).toHaveURL(new RegExp(`item=${id}`));

  await actions.getByRole("button", { name: "Give out" }).click();
  // More than there is: refused, and what was typed stays.
  await dialog.getByLabel("How many?").fill("11");
  await dialog.getByLabel("Who is it for?").selectOption({ index: 1 });
  await dialog.getByRole("button", { name: "Give out" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByLabel("How many?")).toHaveValue("11");
  await dialog.getByLabel("How many?").fill("3");
  await shot(page, "give");
  await dialog.getByRole("button", { name: "Give out" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  await expect(panel.locator("dd").first()).toHaveText(/^7 /);
  await expect(panel.getByTestId("item-panel-history").getByRole("listitem").first()).toContainText("3");

  await actions.getByRole("button", { name: "Count" }).click();
  await expect(dialog.getByText(/There should be 7/)).toBeVisible();
  await dialog.getByLabel(/How many are there/).fill("6");
  const why = dialog.locator('select[name="reason"]');
  if (await why.count()) await why.selectOption("LOST");
  await shot(page, "count");
  await dialog.getByRole("button", { name: "Save count" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  await expect(panel.locator("dd").first()).toHaveText(/^6 /);

  // One store room: there is nowhere to move it to, so Move is not offered. With a second one it is.
  await expect(actions.getByRole("button", { name: "Move" })).toHaveCount(0);
  await page.goto("/assets/inventory/settings/stock-locations");
  const add = page.locator("#stock-location-add");
  const other = (await add.locator("option:not([value=''])").first().textContent())!.trim();
  await expect(async () => {
    await add.selectOption({ label: other });
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.locator("main li").filter({ hasText: other })).toBeVisible({ timeout: 8_000 });
  }).toPass({ timeout: 30_000 });

  await page.goto(`/assets?item=${id}`);
  await actions.getByRole("button", { name: "Move" }).click();
  await dialog.getByLabel("How many?").fill("2");
  await dialog.getByLabel("Where is it going?").selectOption({ label: other });
  await shot(page, "move");
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  // Two places now, and just as much in all.
  await expect(panel.getByText("2 places", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(panel.locator("dd").first()).toHaveText(/^6 /);

  // Move it back, then the second store room can be taken off again.
  await actions.getByRole("button", { name: "Move" }).click();
  await dialog.getByLabel("Where from?").selectOption({ label: `${other} (2)` });
  await dialog.getByLabel("How many?").fill("2");
  await dialog.getByLabel("Where is it going?").selectOption({ index: 1 });
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  await expect(panel.getByText("2 places", { exact: true })).toHaveCount(0, { timeout: 20_000 });
  await expect(panel.locator("dd").first()).toHaveText(/^6 /);
  await page.goto("/assets/inventory/settings/stock-locations");
  const row = page.locator("main li").filter({ hasText: other });
  await expect(async () => {
    await page.keyboard.press("Escape");
    await row.getByRole("button", { name: /^More for / }).click({ timeout: 3_000 });
    await page.getByRole("menuitem", { name: /^Remove/ }).click({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Remove", exact: true }).click();
  await expect(row).toHaveCount(0, { timeout: 20_000 });
  await page.goto(`/assets?item=${id}`);
  await expect(panel.getByRole("heading", { name })).toBeVisible({ timeout: 30_000 });
  await shot(page, "supply");

  // Equipment opens the same panel: who has it, what to do, what happened.
  await page.goto("/assets?part=equipment");
  await page.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true }).first().click();
  const equipment = page.getByTestId("asset-preview").filter({ visible: true });
  await expect(equipment.getByText("Who has it")).toBeVisible({ timeout: 20_000 });
  await expect(equipment.getByTestId("item-panel-history").getByRole("listitem").first()).toBeVisible();
  await equipment.getByText("More details").click();
  await expect(equipment.getByText("Serial", { exact: true })).toBeVisible();
  await shot(page, "equipment");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/assets?item=${id}`);
  await expect(panel).toBeVisible({ timeout: 20_000 });
  await fits(page);
  await shot(page, "supply-phone");
});
