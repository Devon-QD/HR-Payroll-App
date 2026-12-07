import { expect, test, type Page } from "playwright/test";

/**
 * Asset platform slices 1a + 1b on STAGING:
 *  - nothing changes before setup (built-in category list, register as before)
 *  - the starter groups and categories, a category field, and the
 *    category-aware form through draft → approval → asset page
 *  - a scoped grant: an employee-only login given Furniture-group view
 *    access opens Assets but sees no ICT asset, then loses it on revoke.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_ASSET_APPROVER_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !APPROVER || !EMPLOYEE || !PASSWORD,
  "staging only",
);
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const MODEL = `Platformcheck${Date.now().toString(36)}`;

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** Choose the option whose text contains `text` (labels include names). */
async function selectByText(page: Page, selector: string, text: string) {
  const value = await page
    .locator(selector)
    .first()
    .evaluate((el, wanted) => {
      const option = [...(el as HTMLSelectElement).options].find((o) => o.text.includes(wanted));
      return option?.value ?? null;
    }, text);
  expect(value, `option containing "${text}" in ${selector}`).not.toBeNull();
  await page.locator(selector).first().selectOption(value!);
}

test("before setup: the form keeps the built-in categories", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/assets/new");
  const form = page.getByTestId("asset-form").filter({ visible: true });
  await expect(form.locator('select[name="category"]')).toBeVisible();
  await expect(form.locator('select[name="categoryDefinitionId"]')).toHaveCount(0);
});

/** /assets streams (it has a loading screen), so "not found" arrives as a 200 page. */
async function expectAssetsRefused(page: Page) {
  await page.goto("/assets");
  await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("asset-count-filters")).toHaveCount(0);
}

test("an employee-only login cannot open Assets", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  await expectAssetsRefused(page);
});

test("setup: starter set, then a required field on Computer equipment", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/assets/setup");
  await page.getByRole("button", { name: "Add suggested groups and categories" }).click();
  const groups = page.getByTestId("asset-group-list");
  await expect(groups.getByText("Furniture & Office Equipment").first()).toBeVisible({ timeout: 15_000 });
  for (const name of ["ICT", "Facilities", "Fleet", "Health & Safety"]) {
    await expect(groups.getByText(name, { exact: true })).toBeVisible();
  }
  // A group opens in the side panel with its members.
  await groups.getByRole("link").filter({ has: page.getByText("ICT", { exact: true }) }).click();
  const groupPanel = page.getByTestId("asset-setup-panel");
  await expect(groupPanel.getByRole("heading", { name: "ICT" })).toBeVisible();
  await expect(groupPanel.getByRole("heading", { name: "Members" })).toBeVisible();

  await page.getByRole("link", { name: /^Categories \d+$/ }).click();
  await page
    .getByTestId("asset-category-list")
    .getByRole("link")
    .filter({ has: page.getByText("Computer equipment", { exact: true }) })
    .first()
    .click();
  const computers = page.getByTestId("asset-setup-panel");
  await expect(computers.getByRole("heading", { name: "Computer equipment" })).toBeVisible();
  await expect(computers).toContainText("COMPUTER_EQUIPMENT");
  await computers.getByText("Add a field").click();
  await computers.locator('input[name="label"]').first().fill("RAM (GB)");
  await computers.locator('input[name="key"]').first().fill("ram_gb");
  await computers.locator('select[name="fieldType"]').first().selectOption("NUMBER");
  await computers.locator('input[name="required"]').first().check();
  await computers.getByRole("button", { name: "Add field" }).click();
  await expect(computers.getByText("ram_gb · Number · required")).toBeVisible({ timeout: 15_000 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asset-setup.png`, fullPage: true });
});

test("category-aware registration: draft, approval, details on the asset page", async ({ page, browser }) => {
  await signIn(page, ADMIN);
  await page.goto("/assets/new");
  const form = page.getByTestId("asset-form").filter({ visible: true });
  await selectByText(page, 'form[data-testid="asset-form"] select[name="categoryDefinitionId"]', "Computer equipment");
  await expect(form.getByText("Looked after by ICT")).toBeVisible();
  const ram = form.locator('input[name="attr.ram_gb"]');
  await expect(ram).toBeVisible();
  await form.locator('input[name="manufacturer"]').fill("E2E");
  await form.locator('input[name="modelName"]').fill(MODEL);
  await ram.fill("16");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asset-new-category.png`, fullPage: true });
  await form.getByRole("button", { name: "Submit for review" }).first().click();
  await page.waitForURL(/\/assets\/drafts\?submitted=1/, { timeout: 30_000 });

  const approverContext = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const approver = await approverContext.newPage();
  await signIn(approver, APPROVER);
  await approver.goto("/assets/drafts");
  const row = approver.getByTestId("draft-row").filter({ hasText: MODEL, visible: true }).first();
  await row.getByRole("button", { name: "Approve and create" }).click();
  await approver.waitForURL(/\/assets\/c[a-z0-9]+/, { timeout: 30_000 });
  // Category values are the Technical specifications card on the overview (phase D).
  await expect(approver.getByTestId("asset-specifications").filter({ visible: true }).first()).toBeVisible();
  await expect(approver.getByText("Managed by").first()).toBeVisible();
  await expect(approver.getByText("RAM (GB)").first()).toBeVisible();
  if (SHOTS) await approver.screenshot({ path: `${SHOTS}/asset-category-details.png`, fullPage: true });
  await approverContext.close();
});

test("a Furniture-group grant opens Assets for an employee but shows no ICT asset; revoke removes it", async ({ page, browser }) => {
  await signIn(page, ADMIN);
  await page.goto("/assets/access");
  const form = page.getByTestId("asset-access-form").filter({ visible: true });
  await selectByText(page, '[data-testid="asset-access-form"] select[name="userId"]', EMPLOYEE);
  await form.locator('input[name="actions"][value="view"]').check();
  await form.locator("label").filter({ hasText: "Furniture & Office Equipment" }).locator('input[name="managementGroupIds"]').check();
  await form.locator('input[name="reason"]').fill("E2E scoped check");
  await form.getByRole("button", { name: "Give access" }).click();
  await expect(page.getByText("Access given.").first()).toBeVisible({ timeout: 15_000 });

  const empContext = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const emp = await empContext.newPage();
  await signIn(emp, EMPLOYEE);
  await emp.goto("/assets");
  await expect(emp.getByTestId("asset-count-filters").filter({ visible: true }).first()).toBeVisible({
    timeout: 15_000,
  });
  // Staging's assets are all computer equipment (ICT): none is in reach.
  await expect(emp.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true })).toHaveCount(0);
  await expect(emp.getByText(MODEL)).toHaveCount(0);
  if (SHOTS) await emp.screenshot({ path: `${SHOTS}/asset-scoped-employee.png`, fullPage: true });

  // Revoke as admin; the employee loses the screen again.
  await page.reload();
  const row = page.locator("tr").filter({ hasText: "Furniture & Office Equipment" }).first();
  await row.locator('input[name="reason"]').fill("E2E done");
  await row.getByRole("button", { name: "Revoke" }).click();
  // The row's form goes once it is revoked, so the status is the confirmation.
  await expect(page.locator("tr").filter({ hasText: "Furniture & Office Equipment" }).first()).toContainText("Revoked", {
    timeout: 15_000,
  });
  await expectAssetsRefused(emp);
  await empContext.close();
});
