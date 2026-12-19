import ExcelJS from "exceljs";
import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Records & Governance R4b on STAGING (staging data only; never production):
 *  - an Excel register with its own column names is matched, checked, imported and undone
 *  - the register's columns are chosen and the view is saved
 * Screenshots of the new screens go to E2E_BASELINE_DIR when set.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const RUN = Date.now().toString(36).toUpperCase().slice(-6);

async function signIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  return page;
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/registry-r4b-${name}.png`, fullPage: true });
}

async function workbook(rows: (string | Date)[][]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Old register");
  for (const row of rows) sheet.addRow(row);
  return Buffer.from(await book.xlsx.writeBuffer());
}

test("an Excel register with its own column names is matched, imported and undone", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  // A type to import into: Circular from the library (added switched off, numbering ready).
  await page.goto("/settings/registry/library");
  const circular = page.getByTestId("type-library").getByRole("checkbox", { name: "Circular", exact: true });
  if (!(await circular.isDisabled())) {
    await circular.check();
    await page.getByTestId("type-library").getByRole("button", { name: /^Add 1 switched off$/ }).click();
    await expect(circular).toBeDisabled({ timeout: SETTLE });
  }

  await page.goto("/settings/registry/import");
  const file = await workbook([
    ["Number", "Heading", "Series", "Issued on"],
    [`CIR/1999/${RUN}-1`, `E2E ${RUN} old circular one`, "CIR", new Date(Date.UTC(1999, 2, 4))],
    [`CIR/1999/${RUN}-2`, `E2E ${RUN} old circular two`, "CIR", new Date(Date.UTC(1999, 5, 9))],
  ]);
  await page.getByTestId("import-file").setInputFiles({
    name: `e2e-${RUN}.xlsx`,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: file,
  });
  const mapping = page.getByTestId("import-mapping");
  await expect(mapping).toContainText("Heading", { timeout: SETTLE });
  await mapping.getByLabel("Column Heading goes into").selectOption("subject");
  await mapping.getByLabel("Column Series goes into").selectOption("type");
  await mapping.getByLabel("Column Issued on goes into").selectOption("date");
  await expect(mapping.getByLabel("Column Number goes into")).toHaveValue("reference");
  await shot(page, "import-mapping");
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(page.getByTestId("import-ready")).toContainText("2 references ready to import", { timeout: SETTLE });
  await page.getByRole("button", { name: /^Import 2 references$/ }).click();
  await expect(page.getByText(/Imported 2 references/).first()).toBeVisible({ timeout: SETTLE });

  const batch = page.getByTestId("import-batches").locator("li").filter({ hasText: `e2e-${RUN}.xlsx` });
  await expect(batch).toBeVisible({ timeout: SETTLE });
  await page.goto(`/registry?query=${encodeURIComponent(`E2E ${RUN} old circular`)}`);
  await expect(page.getByText(`CIR/1999/${RUN}-1`).filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });

  await page.goto("/settings/registry/import");
  await batch.getByRole("button", { name: "Undo this import" }).click();
  await batch.getByLabel("Why is it being undone?").fill(`E2E ${RUN}: test import`);
  await shot(page, "import-undo");
  await batch.getByRole("button", { name: "Undo the import" }).click();
  await expect(page.getByText(/Import undone: 2 references removed/).first()).toBeVisible({ timeout: SETTLE });
  await expect(batch.getByText("Undone", { exact: true })).toBeVisible({ timeout: SETTLE });
  await page.goto(`/registry?query=${encodeURIComponent(`E2E ${RUN} old circular`)}`);
  await expect(page.getByText(`CIR/1999/${RUN}-1`)).toHaveCount(0);
});

test("the register's columns are chosen and the view is saved for later", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/registry");
  await page.getByTestId("register-columns").click();
  const choices = page.getByTestId("register-column-choices");
  await choices.getByRole("checkbox", { name: "Responsible officer" }).check();
  await choices.getByRole("checkbox", { name: "Generated by" }).uncheck();
  await page.getByRole("button", { name: "Show these columns" }).click();
  // The choice travels in the address (and so in saved views and links).
  await page.waitForURL(/cols=type%2Cdepartment%2Cauthority%2Cdate%2Cofficer|cols=type,department,authority,date,officer/, { timeout: SETTLE });
  const chosen = page.url();
  // Fresh staging may have no references (no table): check the headers only when there are rows.
  const hasTable = (await page.getByRole("table").count()) > 0;
  if (hasTable) {
    await expect(page.getByRole("columnheader", { name: "Responsible officer" })).toBeVisible({ timeout: SETTLE });
    await expect(page.getByRole("columnheader", { name: "Generated by" })).toHaveCount(0);
  }

  await page.getByTestId("register-views").click();
  await page.getByLabel("Save what you see now as").fill(`E2E view ${RUN}`);
  await shot(page, "views");
  await page.getByRole("button", { name: "Save view" }).click();
  await expect(page.getByText(new RegExp(`Saved the view .E2E view ${RUN}`)).first()).toBeVisible({ timeout: SETTLE });
  await page.keyboard.press("Escape");

  await page.goto("/registry");
  if (hasTable) await expect(page.getByRole("columnheader", { name: "Generated by" })).toBeVisible({ timeout: SETTLE });
  await page.getByTestId("register-views").click();
  await page.getByTestId("register-view-list").getByRole("link", { name: `E2E view ${RUN}` }).click();
  await page.waitForURL(/cols=/, { timeout: SETTLE });
  expect(new URL(page.url()).searchParams.get("cols")).toBe(new URL(chosen).searchParams.get("cols"));
  if (hasTable) await expect(page.getByRole("columnheader", { name: "Responsible officer" })).toBeVisible({ timeout: SETTLE });
  // Tidy up: delete the view.
  await page.getByTestId("register-views").click();
  const row = page.getByTestId("register-view-list").locator("li").filter({ hasText: `E2E view ${RUN}` });
  // Delete is in the row's ⋯ menu, then the shared Delete window (v0.215.0).
  await row.getByRole("button", { name: `More for the view E2E view ${RUN}` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("View deleted.").first()).toBeVisible({ timeout: SETTLE });
});
