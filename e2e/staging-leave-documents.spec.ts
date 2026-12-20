import { expect, test, type Page } from "playwright/test";

/**
 * Leave documents on STAGING (extended sick leave, step 1): the starting
 * document kinds are there and can be added, changed and deleted; sick
 * leave's old "after 2 days" setting became a rule that counts the whole
 * absence; the absence gap saves on Leave rules. What it saves, it puts back.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(300_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

test("leave documents: starting kinds, add, rename and delete", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/leave/document-kinds");
  const editor = page.getByTestId("leave-document-kinds");
  await expect(editor).toBeVisible({ timeout: SETTLE });
  for (const name of ["Medical certificate", "Continuing medical certificate", "Fitness to work certificate", "Other supporting document"]) {
    await expect(editor.locator(`input[name="name"][value="${name}"]`)).toHaveCount(1);
  }

  const name = `E2E document ${Date.now()}`;
  const add = page.getByTestId("leave-document-kind-add");
  await add.locator('input[name="name"]').fill(name);
  await add.getByRole("button", { name: "Add" }).click();
  await expect(page.getByText(`"${name}" added.`)).toBeVisible({ timeout: SETTLE });

  const row = page.getByTestId("leave-document-kind-row").filter({ has: page.locator(`input[name="name"][value="${name}"]`) });
  await expect(row).toHaveCount(1, { timeout: SETTLE });
  await row.locator('input[name="name"]').fill(`${name} renamed`);
  await row.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.").first()).toBeVisible({ timeout: SETTLE });

  const renamed = page.getByTestId("leave-document-kind-row").filter({ has: page.locator(`input[name="name"][value="${name} renamed"]`) });
  await expect(renamed).toHaveCount(1, { timeout: SETTLE });
  await renamed.getByRole("button", { name: `Delete ${name} renamed` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText(`"${name} renamed" deleted.`)).toBeVisible({ timeout: SETTLE });
  await expect(renamed).toHaveCount(0, { timeout: SETTLE });
});

test("leave documents: sick leave's rule counts the whole absence", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/leave/types");
  await expect(page.getByRole("row", { name: /Open Sick Leave.*One absence longer than 2 days → Medical certificate/ })).toBeVisible({ timeout: SETTLE });

  await page.getByRole("link", { name: /Open Sick Leave/ }).first().click();
  await page.waitForURL(/\/people\/leave\/types\/[^/]+$/, { timeout: SETTLE });
  await page.goto(`${new URL(page.url()).pathname}/edit`);
  const documents = page.getByTestId("leave-type-documents");
  await expect(documents).toBeVisible({ timeout: SETTLE });
  await expect(documents.getByTestId("leave-document-rule-row")).toHaveCount(1);
  await expect(documents.getByText("One absence longer than 2 days → Medical certificate")).toBeVisible();
  // Types that asked for documents before keep "must come with the request" until changed.
  await expect(documents.getByLabel("It must come with the request")).toBeChecked();
});

test("leave documents: the absence gap saves on Leave rules", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/leave/rules");
  const form = page.getByTestId("leave-rules-absence-form");
  await expect(form).toBeVisible({ timeout: SETTLE });
  const days = form.locator('input[name="absenceGapDays"]');
  const was = await days.inputValue();
  await days.fill(was === "3" ? "4" : "3");
  await form.getByRole("button", { name: "Save absence rule" }).click();
  await expect(page.getByText("Leave rules saved.")).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(days).toHaveValue(was === "3" ? "4" : "3", { timeout: SETTLE });
  await days.fill(was);
  await form.getByRole("button", { name: "Save absence rule" }).click();
  await expect(page.getByText("Leave rules saved.").first()).toBeVisible({ timeout: SETTLE });
});
