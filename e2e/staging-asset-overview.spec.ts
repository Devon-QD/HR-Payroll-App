import { expect, test, type Page } from "playwright/test";

/**
 * Asset enterprise phases C and D on STAGING:
 *  - the usage, mobility and ownership lists start from the suggested values
 *  - a category default is preselected on a new asset
 *  - usage saved on an asset shows in its quick facts
 *  - the asset page has six tabs, and older ?section= links still land
 *  - the give-out window offers a certainty beside "Given on"
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** The first asset in the register (its detail page path). Rows open a preview: `/assets?asset=<id>`. */
async function firstAssetPath(page: Page): Promise<string> {
  await page.goto("/assets");
  const link = page.locator('a[href*="asset="]').filter({ visible: true }).first();
  await expect(link).toBeVisible({ timeout: 15_000 });
  const href = (await link.getAttribute("href")) ?? "";
  const id = new URL(href, "https://x").searchParams.get("asset") ?? "";
  expect(id).not.toBe("");
  return `/assets/${id}`;
}

test("classification lists start from the suggested values", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/assets/setup/lists");
  // The page streams in behind a loading state; wait for the lists first.
  // The app keeps a hidden copy of the page for transitions; use the visible one.
  const lists = page.getByTestId("classification-lists").filter({ visible: true }).first();
  await expect(lists).toBeVisible();
  const starter = page.getByRole("button", { name: "Add suggested values" }).filter({ visible: true }).first();
  if (await starter.isVisible()) {
    await page.waitForLoadState("networkidle");
    await starter.click();
    // The toast says what happened (an error toast fails here with its text).
    await expect(page.locator("[data-sonner-toast]").first()).toContainText(/Added \d+ suggested|already there/, { timeout: 20_000 });
  }
  await expect(lists.getByTestId("classification-list-USAGE")).toContainText("Personal issue");
  await expect(lists.getByTestId("classification-list-MOBILITY")).toContainText("Portable");
  await expect(lists.getByTestId("classification-list-OWNERSHIP")).toContainText("Owned");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asset-classification-lists.png`, fullPage: true });
});

test("a category default is preselected on a new asset", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/assets/new");
  const form = page.getByTestId("asset-form").filter({ visible: true }).first();
  await expect(form).toBeVisible();
  const category = form.locator('select[name="categoryDefinitionId"]');
  test.skip((await category.count()) === 0, "no categories set up on staging");
  const categoryId = await category.evaluate(
    (el) => [...(el as HTMLSelectElement).options].find((o) => o.value && !o.disabled)?.value ?? "",
  );

  await page.goto(`/assets/setup?view=categories&category=${categoryId}`);
  await page.getByText("Defaults for new assets").filter({ visible: true }).first().click();
  const defaults = page.getByTestId("category-defaults-form").filter({ visible: true }).first();
  const usage = defaults.locator('select[name="defaultUsageClassificationId"]');
  const shared = await usage.evaluate(
    (el) => [...(el as HTMLSelectElement).options].find((o) => o.textContent?.trim() === "Shared")?.value ?? "",
  );
  await usage.selectOption(shared);
  await defaults.getByRole("button", { name: "Save defaults" }).click();
  await expect(page.getByText(/Defaults saved/).first()).toBeVisible({ timeout: 15_000 });
  // The form keeps the choice that was just saved (it used to jump back to the old one).
  await expect(usage).toHaveValue(shared);

  await page.goto("/assets/new");
  const fresh = page.getByTestId("asset-form").filter({ visible: true }).first();
  // A choice made before the page has woken up is dropped, so choose until it holds.
  await expect(async () => {
    await fresh.locator('select[name="categoryDefinitionId"]').selectOption(categoryId);
    await expect(fresh.getByTestId("asset-classification-USAGE")).toHaveValue(shared, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
});

test("usage saved on an asset shows in its quick facts", async ({ page }) => {
  await signIn(page, ADMIN);
  const path = await firstAssetPath(page);
  await page.goto(`${path}/edit`);
  const form = page.getByTestId("asset-form").filter({ visible: true }).first();
  const usage = form.getByTestId("asset-classification-USAGE");
  await expect(usage).toBeVisible();
  const personal = await usage.evaluate(
    (el) => [...(el as HTMLSelectElement).options].find((o) => o.textContent?.trim() === "Personal issue")?.value ?? "",
  );
  await usage.selectOption(personal);
  await form.getByRole("button", { name: /save/i }).first().click();
  await page.waitForURL((url) => !url.pathname.endsWith("/edit"), { timeout: 30_000 });
  await page.goto(path);
  // Usage shows in the details card and on the condition tile.
  await expect(page.getByTestId("asset-particulars").filter({ visible: true }).first()).toContainText("Personal issue");
  await expect(page.getByTestId("asset-stat-condition").filter({ visible: true }).first()).toContainText("Personal issue");
});

test("the asset page has four tabs, the current state on top, and older links still land", async ({ page }) => {
  await signIn(page, ADMIN);
  const path = await firstAssetPath(page);
  await page.goto(path);
  const tabs = page.getByTestId("asset-detail-tabs").filter({ visible: true }).first();
  await expect(tabs).toBeVisible();
  for (const label of ["Overview", "History", "Purchase", "Documents"]) {
    await expect(tabs.getByRole("button", { name: new RegExp(`^${label}`) })).toBeVisible();
  }
  await expect(page.getByTestId("asset-particulars").filter({ visible: true }).first()).toBeVisible();
  const now = page.getByTestId("asset-summary").filter({ visible: true }).first();
  for (const label of ["Who has it", "Where it is", "Condition", "Last stock count"]) await expect(now).toContainText(label);
  await expect(page.getByTestId("asset-summary").filter({ visible: true }).first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asset-overview.png`, fullPage: true });
  // Phone width: the summary tiles wrap and the page never scrolls sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("asset-summary").filter({ visible: true }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asset-overview-phone.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 900 });

  await tabs.getByRole("button", { name: /^History/ }).click();
  await expect(page.getByTestId("asset-section-history").filter({ visible: true }).first()).toBeVisible();
  await expect(page).toHaveURL(/section=history/);
  // Stock counts are folded into History; the top card opens them.
  await tabs.getByRole("button", { name: /^Overview/ }).click();
  await now.getByRole("button", { name: /^Stock counts/ }).click();
  await expect(page).toHaveURL(/section=verification/);
  await expect(page.getByTestId("asset-section-verification").filter({ visible: true }).first()).toHaveAttribute("open", "");
  await tabs.getByRole("button", { name: /^Purchase/ }).click();
  await expect(page.getByTestId("asset-section-financials").filter({ visible: true }).first()).toBeVisible();

  // Bookmarks from the three-section layout.
  await page.goto(`${path}?section=lifecycle`);
  await expect(page.getByTestId("asset-section-custody").filter({ visible: true }).first()).toHaveAttribute("open", "");
  await page.goto(`${path}?section=resources`);
  await expect(page.getByTestId("asset-section-documents").filter({ visible: true }).first()).toBeVisible();
  await page.goto(`${path}?tab=specs`);
  await expect(page.getByTestId("asset-section-overview").filter({ visible: true }).first()).toBeVisible();
});

test("the give-out window offers a certainty beside Given on", async ({ page }) => {
  await signIn(page, ADMIN);
  // Something in stock, so it can always be given out.
  await page.goto("/assets?status=AVAILABLE");
  const link = page.locator('a[href*="asset="]').filter({ visible: true }).first();
  await expect(link).toBeVisible({ timeout: 15_000 });
  const id = new URL((await link.getAttribute("href")) ?? "", "https://x").searchParams.get("asset");
  await page.goto(`/assets/${id}`);
  await expect(page.getByTestId("asset-detail-tabs").filter({ visible: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Give out", exact: true }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Date, condition and type").click();
  const precision = dialog.locator('select[name="assignedAtPrecision"]');
  await expect(precision).toHaveValue("EXACT");
  await precision.selectOption("UNKNOWN");
  await expect(dialog.locator('input[name="assignedAt"]')).toHaveCount(0);
  await precision.selectOption("YEAR");
  await expect(dialog.locator('input[name="assignedAt"]')).toHaveAttribute("type", "number");
  await dialog.getByRole("button", { name: /cancel/i }).first().click();
});
