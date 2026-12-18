import { expect, test, type Page } from "playwright/test";

/**
 * Supplies (consumables) on STAGING: set up categories and a store, add an
 * item with levels, receive it, issue some for general use, see the
 * movement, start and cancel a count, and open the setup tabs and both
 * reports. Adds one item and a few movements to staging.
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

test("set up, receive, issue, count and report on a supply item", async ({ page }) => {
  await signIn(page);
  const name = `E2E toner ${Date.now().toString(36)}`;

  // Categories: one click adds the usual ones.
  await page.goto("/assets/consumables/setup");
  const starter = page.getByRole("button", { name: "Add the usual categories" });
  if (await starter.count()) {
    await starter.first().click();
    await expect(page.getByRole("button", { name: "Delete Toner & ink" })).toBeVisible();
  }

  // A store: the first location that is not one yet.
  await page.goto("/assets/consumables/setup/stores");
  const storeSelect = page.locator("#store-location");
  if (await storeSelect.count()) {
    const options = storeSelect.locator("option:not([value=''])");
    const stores = page.getByRole("button", { name: "Stop using" });
    if ((await options.count()) > 0 && (await stores.count()) === 0) {
      await storeSelect.selectOption({ index: 1 });
      await page.getByRole("button", { name: "Add store" }).click();
      await expect(stores.first()).toBeVisible();
    }
  }

  // A new item with levels.
  await page.goto("/assets/consumables/new");
  await page.locator("#item-name").fill(name);
  const lowLevel = page.getByLabel("Low level");
  if (await lowLevel.count()) {
    await lowLevel.fill("2");
    await page.getByLabel("Reorder point").fill("3");
    await page.getByLabel("Maximum").fill("10");
  }
  await page.getByRole("button", { name: "Add item" }).click();
  await page.waitForURL(/\/assets\/consumables\/(?!new)[^/?]+$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name }).first()).toBeVisible();
  const itemUrl = page.url();

  // Receive 5.
  await page.getByRole("button", { name: "Receive", exact: true }).first().click();
  const receive = page.getByRole("dialog");
  await expect(receive.getByText("Receive stock")).toBeVisible();
  await receive.getByLabel(`Received ${name}`).fill("5");
  await receive.getByRole("button", { name: /^Receive 5 items$/ }).click();
  await expect(receive).toBeHidden({ timeout: 20_000 });

  // Issue 1 for general use.
  await page.goto(itemUrl);
  await page.getByRole("button", { name: "Issue out" }).first().click();
  const issue = page.getByRole("dialog");
  await issue.getByRole("radio", { name: "General use" }).click();
  await issue.getByRole("button", { name: /^Issue 1 item$/ }).click();
  await expect(issue).toBeHidden({ timeout: 20_000 });
  await page.reload();
  await expect(page.getByRole("link", { name: "5 received" })).toBeVisible();
  await expect(page.getByRole("link", { name: "1 to general use" })).toBeVisible();
  await expect(page.getByRole("meter", { name: "4 on hand of 10" })).toBeVisible();

  // The ledger shows both moves.
  await page.goto("/assets/consumables/movements");
  await expect(page.getByRole("link", { name: `1 × ${name} to general use` })).toBeVisible();

  // A count: start, then cancel (approval needs a second person).
  await page.goto("/assets/consumables/counts");
  await expect(page.getByRole("heading", { name: "Stock counts" })).toBeVisible();
  const start = page.getByRole("button", { name: "Start count" });
  if (await start.isEnabled()) {
    await start.click();
    await page.waitForURL(/\/assets\/consumables\/counts\/[^/]+$/, { timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Save progress" })).toBeVisible();
    await page.getByRole("button", { name: "Cancel count" }).click();
    await expect(page.getByText("Cancelled").first()).toBeVisible({ timeout: 20_000 });
  }

  // Setup tabs, the reorder list and both reports open.
  for (const path of [
    "/assets/consumables",
    "/assets/consumables/reorder",
    "/assets/consumables/setup/suppliers",
    "/assets/consumables/setup/levels",
    "/assets/consumables/setup/kits",
    "/assets/consumables/setup/budgets",
    "/assets/consumables/setup/alerts",
    "/reports/assets/consumables-usage",
    "/reports/assets/consumables-stock",
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBeLessThan(400);
    await expect(page.locator("main")).not.toContainText("Something went wrong");
  }
  // The on-hand report (last page opened) lists the new item.
  await expect(page.getByRole("row", { name: new RegExp(`${name} .* 4 2 / 3 / 10 OK`) })).toBeVisible();
});
