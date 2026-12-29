import { expect, test, type Page } from "playwright/test";

/**
 * Asset platform slice 1d on STAGING — departments:
 *  - People › Organization: a division and a unit inside it (Structure section)
 *  - renaming the unit keeps its earlier name
 *  - a custodian on the division; the unit shows it inherits that custodian
 *  - an asset made the unit's responsibility shows it, and the division's
 *    page lists it
 *  - a grant limited to the division lets an employee-only login open that
 *    asset but not others; revoking removes it again
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD,
  "staging only",
);
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const RUN = Date.now().toString(36).toUpperCase();
const DIVISION = `Deptcheck Division ${RUN}`;
const UNIT = `Deptcheck Unit ${RUN}`;
const UNIT_RENAMED = `Deptcheck Team ${RUN}`;

let divisionId = "";
let unitId = "";
let assetId = "";
let assetNumber = "";

/** Streaming pages hold a hidden copy for a moment; only the visible one counts. */
const byTestId = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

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

async function departmentIdByName(page: Page, name: string): Promise<string> {
  await page.goto("/assets/departments");
  // Each row picks the department into the side panel (?selected=<id>).
  const row = byTestId(page, "department-tree")
    .getByRole("link")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();
  const href = await row.getAttribute("href");
  expect(href).toMatch(/^\/assets\/people\?view=departments&selected=[^&]+$/);
  return new URL(`https://x${href}`).searchParams.get("selected")!;
}

async function createDepartment(page: Page, name: string, kind: string, inside?: string) {
  await page.goto("/people/structure/departments/new");
  await page.locator('input[name="name"]').fill(name);
  const structure = byTestId(page, "department-structure");
  await structure.locator('select[name="kind"]').selectOption(kind);
  if (inside) await selectByText(page, '[data-testid="department-structure"] select[name="parentId"]', inside);
  await page.getByRole("button", { name: "Save department" }).first().click();
  await expect(page.getByText("Department created successfully.").first()).toBeVisible({ timeout: 15_000 });
}

test("a division and a unit inside it, kept in People › Organization", async ({ page }) => {
  await signIn(page, ADMIN);
  await createDepartment(page, DIVISION, "DIVISION");
  await createDepartment(page, UNIT, "UNIT", DIVISION);
  divisionId = await departmentIdByName(page, DIVISION);
  unitId = await departmentIdByName(page, UNIT);

  await page.goto(`/people/structure/departments/${unitId}`);
  const summary = byTestId(page, "department-structure-summary");
  await expect(summary.getByRole("link", { name: DIVISION })).toBeVisible();
  await expect(summary).toContainText("Unit");
});

test("renaming the unit keeps its earlier name", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/people/structure/departments/${unitId}/edit`);
  await page.locator('input[name="name"]').fill(UNIT_RENAMED);
  await page.getByRole("button", { name: "Save department" }).first().click();
  await expect(page.getByText("Department updated successfully.").first()).toBeVisible({ timeout: 15_000 });

  await page.goto(`/people/structure/departments/${unitId}`);
  await expect(byTestId(page, "department-structure-summary")).toContainText(`${UNIT} until`);
  await page.goto(`/assets/departments/${unitId}`);
  await expect(page.getByRole("heading", { name: UNIT_RENAMED }).filter({ visible: true })).toBeVisible();
  await expect(page.getByText("Names over time").filter({ visible: true })).toBeVisible();
});

test("a custodian on the division covers the unit below it", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/assets/departments/${divisionId}`);
  const form = byTestId(page, "add-department-role-form");
  const employee = form.locator('select[name="employeeId"]');
  const firstEmployee = await employee.evaluate((el) => (el as HTMLSelectElement).options[1]?.value ?? "");
  expect(firstEmployee).not.toBe("");
  await employee.selectOption(firstEmployee);
  await form.locator('select[name="role"]').selectOption("CUSTODIAN");
  await form.getByRole("button", { name: "Add contact" }).click();
  await expect(byTestId(page, "department-roles")).toContainText("Custodian", { timeout: 15_000 });

  await page.goto(`/assets/departments/${unitId}`);
  await expect(page.getByText(`the custodian of ${DIVISION}`).filter({ visible: true })).toBeVisible();
});

test("an asset made the unit's responsibility shows it, and the division lists it", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/assets");
  const link = page.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true }).first();
  await expect(link).toBeVisible({ timeout: 15_000 });
  assetId = new URL(`https://x${await link.getAttribute("href")}`).searchParams.get("asset") ?? "";
  expect(assetId).not.toBe("");

  await page.goto(`/assets/${assetId}/edit`);
  await selectByText(
    page,
    'form[data-testid="asset-form"] select[name="responsibleDepartmentId"]',
    `${DIVISION} › ${UNIT_RENAMED}`,
  );
  // A category confirmed by an earlier spec may ask for required details (e.g. RAM) on the next edit.
  const required = byTestId(page, "asset-form").locator("input[required]:not([type=hidden]):not([type=checkbox])");
  for (const input of await required.all()) {
    if (!(await input.isVisible()) || (await input.inputValue()) !== "") continue;
    await input.fill((await input.getAttribute("type")) === "date" ? "2026-01-01" : "8");
  }
  await byTestId(page, "asset-form").getByRole("button", { name: "Save asset" }).first().click();
  await page.waitForURL(new RegExp(`/assets/${assetId}(\\?|$)`), { timeout: 30_000 });
  await expect(page.getByText(`${DIVISION} › ${UNIT_RENAMED}`).filter({ visible: true }).first()).toBeVisible();

  await page.goto(`/assets/departments/${divisionId}`);
  const assets = byTestId(page, "department-assets");
  await expect(assets).toBeVisible();
  assetNumber = (await assets.getByRole("link").first().textContent())?.trim() ?? "";
  expect(assetNumber).not.toBe("");
});

test("a division-limited grant opens that asset for an employee, not others; revoke removes it", async ({
  page,
  browser,
}) => {
  await signIn(page, ADMIN);
  await page.goto("/assets/access");
  // The detailed form sits folded under the register cards.
  await page.getByTestId("asset-access-other").filter({ visible: true }).first().locator("summary").click();
  const form = byTestId(page, "asset-access-form");
  await selectByText(page, '[data-testid="asset-access-form"] select[name="userId"]', EMPLOYEE);
  await form.locator('input[name="actions"][value="view"]').check();
  await form.locator("label").filter({ hasText: DIVISION }).first().locator('input[name="departmentIds"]').check();
  await form.locator('input[name="reason"]').fill("E2E department check");
  await form.getByRole("button", { name: "Give access" }).click();
  await expect(page.getByText("Access given.").first()).toBeVisible({ timeout: 15_000 });

  const empContext = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const emp = await empContext.newPage();
  await signIn(emp, EMPLOYEE);
  await emp.goto("/assets");
  // Exactly the one asset the division is responsible for (a row has several links to it).
  const rowLinks = emp.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true });
  await expect(rowLinks.first()).toBeVisible({ timeout: 15_000 });
  const hrefs = await rowLinks.evaluateAll((links) => links.map((l) => l.getAttribute("href") ?? ""));
  const seen = [...new Set(hrefs.map((h) => new URL(`https://x${h}`).searchParams.get("asset")))];
  expect(seen).toEqual([assetId]);
  await emp.goto(`/assets/${assetId}`);
  await expect(emp.getByText(assetNumber).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(emp.getByText("Page not found")).toHaveCount(0);

  await page.reload();
  const row = page.locator("tr").filter({ hasText: `responsible: ${DIVISION}` }).first();
  await row.locator('input[name="reason"]').fill("E2E done");
  await row.getByRole("button", { name: "Revoke" }).click();
  await expect(page.locator("tr").filter({ hasText: `responsible: ${DIVISION}` }).first()).toContainText("Revoked", {
    timeout: 15_000,
  });
  await emp.goto("/assets");
  await expect(emp.getByText("Page not found").filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await empContext.close();
});
