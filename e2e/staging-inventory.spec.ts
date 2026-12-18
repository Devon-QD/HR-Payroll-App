import { expect, test, type Page } from "playwright/test";

/**
 * Inventory on STAGING: starter categories and units, a place that holds
 * stock, a new item with levels and opening stock, the stock register with
 * its inspection panel, an edit, a pack size and archiving. Adds one item
 * (archived at the end) and one opening-stock movement to staging.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(240_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("set up inventory, add an item with opening stock, find it, edit and archive it", async ({ page }) => {
  await signIn(page);
  const name = `E2E toner ${Date.now().toString(36)}`;

  // Assets has an Inventory tab.
  await page.goto("/assets");
  await page.getByRole("link", { name: "Inventory", exact: true }).first().click();
  await expect(page).toHaveURL(/\/assets\/inventory$/);

  // Categories and units: one click adds the usual ones.
  await page.goto("/assets/inventory/settings");
  const starter = page.getByRole("button", { name: "Add the usual categories and units" });
  if (await starter.count()) {
    await starter.first().click();
    await expect(page.getByLabel("Name").first()).toHaveValue(/.+/, { timeout: 20_000 });
  }
  await page.goto("/assets/inventory/settings/units");
  await expect(page.locator('input[name="code"][value="EA"]')).toHaveCount(1);

  // A place that holds stock: keep any there is (the store carried from v0.186.0), else add one.
  await page.goto("/assets/inventory/settings/stock-locations");
  if ((await page.getByText("Default", { exact: true }).count()) === 0) {
    await page.locator("#stock-location-add").selectOption({ index: 1 });
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("Default", { exact: true })).toBeVisible({ timeout: 20_000 });
  }

  // A new toner with levels and 5 on the shelf.
  await page.goto("/assets/inventory/items/new");
  await page.locator("#item-name").fill(name);
  await page.locator("#item-category").selectOption({ label: "Printer supplies › Toner" });
  await page.locator("#item-brand").fill("HP");
  await page.locator("#item-model").fill("CF258A");
  await page.getByLabel("Reorder at").fill("3");
  await page.getByLabel("Maximum").fill("10");
  await page.locator("#open-qty").fill("5");
  await page.locator("#open-cost").fill("685");
  await page.getByRole("button", { name: "Add item" }).click();
  await page.waitForURL(/\/assets\/inventory\/items\/(?!new)[^/?]+$/, { timeout: 30_000 });
  const itemUrl = page.url();
  await expect(page.getByRole("heading", { name }).first()).toBeVisible();
  await expect(page.getByText("5 each available")).toBeVisible();
  await expect(page.getByText("Opening stock").first()).toBeVisible();

  // The register finds it; selecting the row opens the inspection panel beside the list.
  await page.goto(`/assets/inventory?q=${encodeURIComponent(name)}`);
  await page.getByRole("link", { name: `Show ${name}` }).first().click();
  const panel = page.getByTestId("inventory-inspection");
  await expect(panel).toBeVisible();
  await expect(panel.getByText("5 each", { exact: true }).first()).toBeVisible();

  // Edit the brand.
  await page.goto(`${itemUrl}/edit`);
  await page.locator("#item-brand").fill("HP Inc");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(itemUrl, { timeout: 30_000 });
  await expect(page.getByText("HP Inc").first()).toBeVisible();

  // A box of 12.
  await page.locator(`select[name="unitId"]`).selectOption({ label: "Box" });
  await page.locator(`input[name="factor"]`).fill("12");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("1 box = 12 each")).toBeVisible({ timeout: 20_000 });

  // Archive it (it has movements, so it can't be deleted); it moves to Archived items.
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reactivate" })).toBeVisible({ timeout: 20_000 });
  await page.goto(`/assets/inventory?archived=1&q=${encodeURIComponent(name)}`);
  await expect(page.getByRole("link", { name: `Show ${name}` }).first()).toBeVisible();
});
