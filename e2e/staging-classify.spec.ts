import { expect, test, type Page } from "playwright/test";

/**
 * Asset platform slice 1e on STAGING — classifying records made before the
 * platform. Staging's copy has computer equipment held by employees and a
 * few flat locations entered with a free-text type.
 *  - before categories exist, the wizard says so and changes nothing
 *  - after the starter set, the proposed category is confirmed in one go
 *  - the holder's department is confirmed for a group of assets
 *  - a location gets its proposed type
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

/** Streaming pages hold a hidden copy for a moment; only the visible one counts. */
const byTestId = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** True when the wizard says no categories exist yet (read once the section has rendered). */
async function noCategoriesYet(page: Page): Promise<boolean> {
  await page.goto("/assets/setup/classify?step=categories");
  const section = byTestId(page, "classify-category-section");
  await expect(section.locator("h2")).toBeVisible();
  return (await section.getByText("No categories are set up yet.").count()) > 0;
}

/** Adds the starter set unless another spec already did (specs run in name order). */
async function ensureStarterSet(page: Page) {
  if (!(await noCategoriesYet(page))) return;
  await page.goto("/assets/setup");
  await page.getByRole("button", { name: "Add suggested groups and categories" }).filter({ visible: true }).click();
  // Wait for the action's own answer; the button label alone changes while it is still saving.
  await expect(page.getByText(/^Added \d+ group/).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
}

test("before categories exist, the wizard asks for them first", async ({ page }) => {
  await signIn(page);
  test.skip(!(await noCategoriesYet(page)), "categories were already added on this staging copy (refresh staging to cover this)");
  // Nothing to confirm: no category form is offered.
  await expect(byTestId(page, "classify-category")).toHaveCount(0);
});

test("the proposed category is confirmed for a group of assets", async ({ page }) => {
  await signIn(page);
  await ensureStarterSet(page);

  await page.goto("/assets/setup/classify?step=categories");
  const section = byTestId(page, "classify-category").first();
  // With the office sub-categories (v0.237.0) the first group may be Laptops, Desktops or Mobile devices.
  await expect(section).toContainText(/proposed \S/);
  const ticked = await section.locator('input[name="assetIds"]:checked').count();
  expect(ticked).toBeGreaterThan(0);
  await section.getByRole("button", { name: "Confirm category" }).click();
  await expect(page.getByText(`${ticked} asset${ticked === 1 ? "" : "s"} classified.`).filter({ visible: true }).first()).toBeVisible({
    timeout: 15_000,
  });
});

test("the holder's department is confirmed for a group of assets", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets/setup/classify?step=departments");
  await expect(byTestId(page, "classify-department-section").locator("h2")).toBeVisible();
  const section = byTestId(page, "classify-department").filter({ hasText: "the holder's department" }).first();
  // Production may already have every department confirmed; then this copy has nothing to propose.
  test.skip((await section.count()) === 0, "no asset on this staging copy is waiting for its holder's department");
  await expect(section).toBeVisible();
  const ticked = await section.locator('input[name="assetIds"]:checked').count();
  expect(ticked).toBeGreaterThan(0);
  const before = await byTestId(page, "classify-department-section").locator("h2").textContent();
  await section.getByRole("button", { name: "Confirm department" }).click();
  await expect(page.getByText(/assets? classified\./).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(byTestId(page, "classify-department-section").locator("h2")).not.toHaveText(before ?? "", {
    timeout: 15_000,
  });
});

test("a location gets its proposed type", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets/setup/classify?step=locations");
  const form = byTestId(page, "classify-locations");
  const row = form.locator("li").filter({ hasText: "proposed" }).first();
  await expect(row).toBeVisible();
  const name = (await row.locator("a").textContent())?.trim() ?? "";
  await row.locator('input[name="locationIds"]').check();
  await form.getByRole("button", { name: "Classify ticked" }).click();
  await expect(page.getByText("1 location classified.").filter({ visible: true }).first()).toBeVisible({
    timeout: 15_000,
  });
  await page.goto("/assets/locations");
  const entry = byTestId(page, "location-tree").locator("li").filter({ hasText: name }).first();
  await expect(entry).not.toContainText("Needs a type");
});
