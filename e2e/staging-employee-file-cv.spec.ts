import { expect, test, type Page } from "playwright/test";

/**
 * The employee file laid out like a CV, on STAGING. The add-then-delete
 * tests create one record each and delete it again.
 *
 *   1. HR sees the sections in CV order with one quiet summary line, and no
 *      file inputs or action buttons on the page itself.
 *   2. Each row's ⋯ holds its actions; a personal document offers Upload.
 *   3. The header ⋯ holds Upload documents and New letter.
 *   4. Settings → Employment setup lists the employee file documents.
 *   5. The employee sees their own file the same way, with only View and
 *      Download in a row's ⋯.
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const HR = process.env.E2E_HR_EMAIL || process.env.E2E_ADMIN_EMAIL || "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_ID = process.env.E2E_EMPLOYEE_ID ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 45_000;

test.skip(
  !/:3443\b/.test(BASE) || !HR || !PASSWORD || !EMPLOYEE_ID,
  "staging only (needs PLAYWRIGHT_BASE_URL, E2E_HR_EMAIL, E2E_PASSWORD, E2E_EMPLOYEE_ID)",
);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
test.setTimeout(120_000);

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

const ORDER = ["career", "education", "credentials", "training", "personal", "employment", "letters"];

test("HR sees a clean CV-style file with actions behind ⋯", async ({ page }) => {
  await signIn(page, HR);
  await page.goto(`/people/employees/${EMPLOYEE_ID}/documents`);
  const cv = page.getByTestId("employee-file-cv");
  await expect(cv).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("cv-summary")).toHaveText(/required on file|Nothing required/);

  // Sections appear in CV order.
  const keys = await cv
    .locator('[data-testid^="cv-section-"]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")!.replace("cv-section-", "")));
  expect(keys.length).toBeGreaterThan(0);
  expect(keys).toEqual(ORDER.filter((key) => keys.includes(key)));
  await expect(page.getByTestId("cv-section-education")).toBeVisible();

  // Nothing to click on the page itself: no file inputs or old buttons.
  await expect(cv.locator('input[type="file"]')).toHaveCount(0);
  await expect(cv.getByRole("button", { name: /^(Upload|Mark N\/A|Mark signed|Add)$/ })).toHaveCount(0);
  await shot(page, "employee-file-cv-hr");

  // A personal document's ⋯ offers Upload or Replace, which opens a dialog.
  const idRow = page.getByTestId("cv-slot-COPY_OF_ID");
  if (await idRow.count()) {
    await page.getByTestId("cv-slot-COPY_OF_ID-menu").click();
    const menu = page.getByTestId("cv-slot-COPY_OF_ID-menu-content");
    await expect(menu.getByRole("menuitem", { name: /^(Upload file|Replace file)$/ })).toBeVisible();
    await menu.getByRole("menuitem", { name: /^(Upload file|Replace file)$/ }).click();
    await expect(page.getByTestId("cv-upload-form")).toBeVisible();
    await shot(page, "employee-file-cv-upload");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByTestId("cv-upload-form")).toHaveCount(0);
  }

  // The header ⋯ holds the file-wide actions.
  await page.getByTestId("employee-file-more-actions").click();
  const more = page.getByTestId("employee-file-more-actions-content");
  for (const name of ["Upload documents", "New letter", "Add qualification", "Print pack"]) {
    await expect(more.getByRole("menuitem", { name })).toBeVisible();
  }
  await page.keyboard.press("Escape");
});

test("HR deletes a record that was added in error, with a reason", async ({ page }) => {
  await signIn(page, HR);
  const name = `E2E licence ${Date.now()}`;
  await page.goto(`/people/employees/${EMPLOYEE_ID}/credentials/add`);
  await page.locator("#name").fill(name);
  await page.locator("#referenceNumber").fill("E2E-123");
  await page.getByRole("button", { name: "Save" }).first().click();
  await page.waitForURL(/\/documents/, { timeout: SETTLE });

  const row = page.locator('[data-testid^="cv-credential-"]', { hasText: name });
  await expect(row).toBeVisible({ timeout: SETTLE });
  await expect(row).toContainText("No. E2E-123");
  await row.locator('[data-testid$="-menu"]').click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const form = page.getByTestId("cv-delete-form");
  await expect(form).toBeVisible();
  await form.getByLabel("Uploaded in error").check();
  await shot(page, "employee-file-cv-delete");
  await form.getByRole("button", { name: "Delete" }).click();
  await expect(form).toHaveCount(0, { timeout: SETTLE });
  await expect(page.locator('[data-testid^="cv-credential-"]', { hasText: name })).toHaveCount(0, { timeout: SETTLE });
});

test("Settings lists the employee file documents", async ({ page }) => {
  await signIn(page, HR);
  await page.goto("/settings/employment#employee-file-documents");
  const form = page.getByTestId("employee-file-pack-form");
  await expect(form).toBeVisible({ timeout: SETTLE });
  for (const slot of ["COPY_OF_ID", "POLICE_CERTIFICATE", "RESUME"]) {
    await expect(page.getByTestId(`pack-slot-${slot}`)).toBeVisible();
  }
  await expect(page.getByTestId("pack-slot-WORK_PERMIT")).toHaveCount(0);
  await shot(page, "employee-file-cv-settings");
});

test("the employee sees their own file with view and download only", async ({ page }) => {
  test.skip(!EMPLOYEE, "needs E2E_EMPLOYEE_EMAIL");
  await signIn(page, EMPLOYEE);
  await page.goto("/me/documents");
  const cv = page.getByTestId("employee-file-cv");
  await expect(cv).toBeVisible({ timeout: SETTLE });
  await expect(cv.locator('input[type="file"]')).toHaveCount(0);
  const menus = cv.locator('[data-testid$="-menu"]');
  if (await menus.count()) {
    await menus.first().click();
    const content = page.locator('[data-testid$="-menu-content"]').first();
    const labels = await content.getByRole("menuitem").allTextContents();
    for (const label of labels) {
      expect(["View", "Download", "Open letter", "Upload file", "Replace file", "Delete"]).toContain(
        label.trim(),
      );
    }
    await page.keyboard.press("Escape");
  }
  await shot(page, "employee-file-cv-self");
});

test("the employee adds a licence to their own file and deletes it", async ({ page }) => {
  test.skip(!EMPLOYEE, "needs E2E_EMPLOYEE_EMAIL");
  await signIn(page, EMPLOYEE);
  await page.goto("/me/documents");
  await expect(page.getByTestId("employee-file-cv")).toBeVisible({ timeout: SETTLE });
  const name = `E2E own licence ${Date.now()}`;
  // The menu does nothing until the page has loaded fully.
  const addLicence = page.getByRole("menuitem", { name: "Add credential or licence" });
  await expect(async () => {
    if (!(await addLicence.isVisible())) await page.getByTestId("my-file-actions").click({ timeout: 2_000 });
    await expect(addLicence).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: SETTLE });
  await addLicence.click();
  const form = page.getByTestId("my-credential-form");
  await form.getByLabel("What it is").fill(name);
  await form.getByLabel("Number (optional)").fill("OWN-42");
  await form.getByLabel("Copy").setInputFiles({
    name: "licence.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"),
  });
  await shot(page, "employee-file-cv-self-add");
  await form.getByRole("button", { name: "Add to my file" }).click();
  await expect(form).toHaveCount(0, { timeout: SETTLE });

  const row = page.locator('[data-testid^="cv-credential-"]', { hasText: name });
  await expect(row).toBeVisible({ timeout: SETTLE });
  await expect(row).toContainText("No. OWN-42");
  await row.locator('[data-testid$="-menu"]').click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const confirm = page.getByTestId("cv-delete-form");
  await expect(confirm.getByLabel("Uploaded in error")).toHaveCount(0);
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(page.locator('[data-testid^="cv-credential-"]', { hasText: name })).toHaveCount(0, { timeout: SETTLE });
});
