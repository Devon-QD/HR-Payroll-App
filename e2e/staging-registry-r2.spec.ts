import { expect, test, type Page } from "playwright/test";

/**
 * Records & Governance R2 on STAGING (staging data only; never production):
 *  - a reference type that numbers each project separately ({PROJECT})
 *  - generating from a department's "Registry references" card links the
 *    new reference to the department; the card then lists it
 *  - the reference page shows the link under Related records; another
 *    reference is linked with "Link to…", then the link is removed with a
 *    reason
 *  - the pay item setting and the pay run card are present
 * Screenshots of the new screens go to E2E_BASELINE_DIR when set.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const TYPE = `E2E R2 Project ${RUN}`;
const PREFIX = `P${RUN}`;
const PROJECT = `ROAD-${RUN.slice(-3)}`;

const made: { reference: string; href: string }[] = [];
let departmentHref = "";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/registry-r2-${name}.png`, fullPage: true });
}

async function chooseOption(page: Page, selector: string, text: string) {
  const select = page.locator(selector).filter({ visible: true }).first();
  const value = await select.evaluate((el, wanted) => {
    const option = [...(el as HTMLSelectElement).options].find((o) => o.text.includes(wanted));
    return option?.value ?? null;
  }, text);
  expect(value, `${text} is offered`).not.toBeNull();
  await select.selectOption(value!);
}

async function generateHere(page: Page, subject: string): Promise<{ reference: string; href: string }> {
  await chooseOption(page, 'select[name="referenceTypeId"]', TYPE);
  await page.locator('input[name="projectCode"]').first().fill(PROJECT);
  await expect(page.getByTestId("reference-preview").filter({ visible: true }).first()).toContainText(`${PREFIX}/${PROJECT}/`, {
    timeout: 15_000,
  });
  await page.locator('input[name="subject"]').first().fill(subject);
  await page.locator('textarea[name="description"]').first().fill(`Staging check ${RUN}`);
  await page.getByRole("button", { name: "Generate & Register" }).first().click();
  const issued = page.getByTestId("issued-reference").filter({ visible: true }).first();
  const reference = (await issued.textContent({ timeout: 20_000 }))!.trim();
  expect(reference).toMatch(new RegExp(`^${PREFIX}/${PROJECT}/\\d{4}/\\d{3}$`));
  // "View record" is a button-styled link (role button).
  await page.getByRole("button", { name: "View record" }).first().click();
  await page.waitForURL((url) => /^\/registry\/[^/]+$/.test(url.pathname) && url.pathname !== "/registry/new", { timeout: 20_000 });
  return { reference, href: new URL(page.url()).pathname };
}

test("a type numbers each project separately", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings/registry/types/new");
  await page.locator('input[name="name"]').first().fill(TYPE);
  await page.locator('input[name="code"]').first().fill(`Q${RUN}`);
  await page.locator('input[name="startsWith"]').first().fill(PREFIX);
  await chooseOption(page, 'select[name="splitBy"]', "Each project numbers separately");
  await expect(page.getByTestId("type-format-preview").first()).toContainText(`${PREFIX}/PRJ01/`);
  await shot(page, "project-type");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: 20_000 });

  await page.goto("/registry/new");
  made.push(await generateHere(page, `Road works approval ${RUN}`));
  await shot(page, "project-issued");
});

test("generating from a department card links the reference to it", async ({ page }) => {
  await signIn(page);
  // Department ids from the batch form's department list (the structure page opens rows by script).
  await page.goto("/registry/new?mode=batch");
  const select = page.locator('select[name="departmentId"]').first();
  await expect(select).toBeAttached({ timeout: 20_000 });
  const ids = await select.evaluate((el) => [...(el as HTMLSelectElement).options].map((o) => o.value).filter(Boolean));
  expect(ids.length, "staging has a department").toBeGreaterThan(0);
  departmentHref = `/people/structure/departments/${ids[0]}`;
  await page.goto(departmentHref);
  const card = page.getByTestId("module-references").first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  await card.getByRole("button", { name: "Generate reference" }).click();
  await expect(page.getByTestId("generate-link-target")).toBeVisible({ timeout: 15_000 });
  const linked = await generateHere(page, `Department budget memo ${RUN}`);
  made.push(linked);

  await page.goto(departmentHref);
  await expect(page.getByTestId("module-references").first()).toContainText(linked.reference, { timeout: 15_000 });
  await shot(page, "department-card");
});

test("related records: link another reference, then remove the link with a reason", async ({ page }) => {
  await signIn(page);
  await page.goto(made[1]!.href);
  const links = page.getByTestId("registry-links").first();
  await expect(links).toContainText("Department");

  await page.getByRole("button", { name: "Link to…" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('select[name="targetType"]').selectOption("REGISTRY_RECORD");
  await dialog.getByPlaceholder("Name, number or code").fill(made[0]!.reference);
  await dialog.getByRole("radio").first().check({ timeout: 15_000 });
  await dialog.locator('select[name="relation"]').selectOption("IMPLEMENTS");
  await shot(page, "link-dialog");
  await dialog.getByRole("button", { name: "Link", exact: true }).click();
  await expect(links).toContainText(made[0]!.reference, { timeout: 15_000 });
  await shot(page, "related-records");

  // The other reference shows the link the other way round.
  await page.goto(made[0]!.href);
  await expect(page.getByTestId("registry-links").first()).toContainText(made[1]!.reference, { timeout: 15_000 });
  await expect(page.getByTestId("registry-links").first()).toContainText("Implemented by");

  await page.goto(made[1]!.href);
  const row = page.getByTestId("registry-links").first().getByRole("listitem").filter({ hasText: made[0]!.reference });
  await row.getByRole("button", { name: /Unlink|Remove the link/ }).click();
  const remove = page.getByRole("dialog");
  await remove.locator('textarea[name="reason"]').fill("Linked during the staging check");
  await remove.getByRole("button", { name: "Remove link" }).click();
  await expect(page.getByTestId("registry-links").first()).not.toContainText(made[0]!.reference, { timeout: 15_000 });
  await expect(page.getByText("Link removed").first()).toBeVisible();
});

test("pay items offer the approval setting and pay runs show the references card", async ({ page }) => {
  await signIn(page);
  await page.goto("/payroll/settings/components");
  // The new-component form carries the same option (staging may have no pay items to edit).
  await page.getByRole("button", { name: "New component" }).first().click();
  const option = page.locator('input[name="requiresRegistryApproval"]').first();
  await expect(option).toBeVisible({ timeout: 15_000 });
  await expect(option).not.toBeChecked();
  await expect(page.getByText("Needs an approved Registry reference").first()).toBeVisible();
  await shot(page, "pay-item-setting");
  await page.goto("/payroll/runs");
  const run = await page
    .locator('a[href^="/payroll/runs/"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? "").find((href) => /\/payroll\/runs\/[^/]+$/.test(href) && !href.endsWith("/new")));
  if (run) {
    await page.goto(run);
    await expect(page.getByTestId("module-references").first()).toBeVisible({ timeout: 20_000 });
    await shot(page, "pay-run-card");
  }
});
