import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Deleting what people added (v0.70.0), on STAGING only. Writes staging data.
 *
 * - Holidays: add, edit, delete.
 * - Registry categories: add, delete.
 * - Appraisals: a template used by a round cannot be deleted; deleting the
 *   round takes its appraisal with it; then the template can go. The round
 *   can be edited first.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE_NAME = process.env.E2E_EMPLOYEE_NAME ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE_NAME || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });

const RUN = Date.now().toString().slice(-6);

async function signIn(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  return page;
}

/** The one shared Delete window (v0.215.0): its button says "Delete". */
async function confirmDelete(page: Page) {
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
}

function day(offset: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

test("holidays: add, edit and delete", async ({ browser }) => {
  const page = await signIn(browser);
  const name = `E2E holiday ${RUN}`;
  await page.goto("/people/leave/holidays");
  await page.getByRole("button", { name: "Add holiday" }).first().click();
  await page.locator("#name").fill(name);
  await page.locator("#holidayDate").fill("2031-03-03");
  await page.getByRole("button", { name: "Add holiday" }).last().click();
  await expect(page.getByText("Holiday added.").first()).toBeVisible({ timeout: SETTLE });
  // Each row's ⋯ menu holds Edit first and Delete last (v0.215.0).
  await page.getByRole("button", { name: `More for ${name}` }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.locator("#edit-name").fill(`${name} edited`);
  await page.getByRole("button", { name: "Save holiday" }).click();
  await expect(page.getByText("Holiday saved.").first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByText(`${name} edited`).first()).toBeVisible();
  await page.getByRole("button", { name: `More for ${name} edited` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await confirmDelete(page);
  await expect(page.getByText(`Deleted “${name} edited”.`).first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.getByText(`${name} edited`)).toHaveCount(0);
});

test("registry categories: add and delete", async ({ browser }) => {
  const page = await signIn(browser);
  const name = `E2E cat ${RUN}`;
  await page.goto("/settings/registry/lists");
  const add = page.locator("form", { has: page.getByRole("textbox", { name: "Category" }) }).filter({ has: page.getByRole("button", { name: "Add" }) }).last();
  await add.getByRole("textbox", { name: "Category" }).fill(name);
  await add.getByRole("button", { name: "Add" }).click();
  await expect(page.locator(`input[value="${name}"]`)).toHaveCount(1, { timeout: SETTLE });
  // List rows: Delete is in the row's ⋯ menu (v0.215.0).
  await page.getByRole("button", { name: `More for ${name}` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await confirmDelete(page);
  await expect(page.getByText(`Deleted “${name}”.`).first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.locator(`input[value="${name}"]`)).toHaveCount(0);
});

test("appraisals: a used template is refused; deleting the round frees it", async ({ browser }) => {
  const page = await signIn(browser);
  const template = `E2E delete template ${RUN}`;
  const round = `E2E delete round ${RUN}`;
  await page.goto("/appraisals/templates/new");
  await page.getByTestId("template-name").filter({ visible: true }).fill(template);
  await page.getByTestId("template-status").filter({ visible: true }).selectOption("ACTIVE");
  await page.getByTestId("template-save").filter({ visible: true }).click();
  await page.waitForURL(/\/appraisals\/templates\/(?!new$)[a-z0-9]+$/, { timeout: SETTLE });
  const templatePath = new URL(page.url()).pathname;

  await page.goto("/appraisals/rounds/new");
  await page.getByTestId("round-title").filter({ visible: true }).fill(round);
  await page.getByTestId("round-template").filter({ visible: true }).selectOption({ label: template });
  // A period no other run used (same-period appraisals are skipped).
  const endMs = Date.UTC(1990, 0, 1) + (Number(RUN) % 3000) * 86_400_000;
  const end = new Date(endMs).toISOString().slice(0, 10);
  const start = new Date(endMs - 364 * 86_400_000).toISOString().slice(0, 10);
  await page.getByTestId("round-periodStart").filter({ visible: true }).fill(start);
  await page.getByTestId("round-periodEnd").filter({ visible: true }).fill(end);
  await page.getByTestId("round-selfDueDate").filter({ visible: true }).fill(day(10));
  await page.getByTestId("round-supervisorDueDate").filter({ visible: true }).fill(day(14));
  await page.getByTestId("round-audience-SELECTED").filter({ visible: true }).check();
  await page.getByLabel("Filter people").fill(EMPLOYEE_NAME);
  await page.getByTestId("round-people").filter({ visible: true }).getByLabel(EMPLOYEE_NAME, { exact: true }).check();
  await page.getByTestId("round-create").filter({ visible: true }).click();
  await page.waitForURL(/\/appraisals\/rounds\/(?!new$)[a-z0-9]+$/, { timeout: SETTLE });
  const roundPath = new URL(page.url()).pathname;
  const appraisalHref = await page.getByTestId("round-appraisals").filter({ visible: true }).getByTestId("appraisal-row").first().getAttribute("href");

  // Edit the round.
  await page.getByTestId("round-edit-open").click();
  await page.getByTestId("round-edit-form").locator('input[name="title"]').fill(`${round} edited`);
  await page.getByTestId("round-edit-form").getByRole("button", { name: "Save round" }).click();
  await expect(page.getByText(/Round saved/).first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByRole("heading", { name: `${round} edited` }).first()).toBeVisible({ timeout: SETTLE });

  // The template is in use: refused, nothing deleted.
  await page.goto(templatePath);
  await page.getByTestId("remove-appraisalTemplate").click();
  await expect(page.getByText(/cannot be deleted\. It is still used by 1 appraisal round/).first()).toBeVisible({ timeout: SETTLE });

  // Delete the round: it takes its appraisal.
  await page.goto(roundPath);
  await page.getByTestId("remove-appraisalRound").click();
  await expect(page.getByText(/1 unfinished appraisal in the round/).first()).toBeVisible({ timeout: SETTLE });
  await confirmDelete(page);
  await page.waitForURL(/\/appraisals\?tab=rounds/, { timeout: SETTLE });
  await expect(page.getByTestId("appraisal-rounds").filter({ visible: true })).not.toContainText(`${round} edited`);
  if (appraisalHref) {
    await page.goto(appraisalHref);
    await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
  }

  // Now the template goes.
  await page.goto(templatePath);
  await page.getByTestId("remove-appraisalTemplate").click();
  await confirmDelete(page);
  await page.waitForURL(/\/appraisals\/templates$/, { timeout: SETTLE });
  await page.goto(templatePath);
  await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
});
