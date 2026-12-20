import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "playwright/test";

/**
 * Sick leave policies on STAGING (extended sick leave, step 2): the starting
 * pay classes are there; agreements and pay classes can be added and
 * deleted; a policy can be drafted, checked, activated, given a new version
 * and archived; one never activated can be deleted. Step 8b: a template
 * arrives as a draft with empty lengths and is activated only with each
 * section ticked; a draft downloads as a file that imports again. What it
 * adds, it removes or archives.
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

test("sick pay classes: starting classes, add and delete", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/leave/sick-pay-classes");
  const editor = page.getByTestId("sick-pay-classes");
  await expect(editor).toBeVisible({ timeout: SETTLE });
  for (const name of ["Full pay", "Half pay", "No pay", "NIS + top-up to full pay"]) {
    await expect(editor.locator(`input[name="name"][value="${name}"]`)).toHaveCount(1);
  }
  const name = `E2E pay ${Date.now()}`;
  const add = page.getByTestId("sick-pay-class-add");
  await add.locator('input[name="name"]').fill(name);
  await add.locator('input[name="payPercent"]').fill("75");
  await add.getByRole("button", { name: "Add" }).click();
  await expect(page.getByText(`"${name}" added.`)).toBeVisible({ timeout: SETTLE });
  const row = page.getByTestId("sick-pay-class-row").filter({ has: page.locator(`input[name="name"][value="${name}"]`) });
  await expect(row).toHaveCount(1, { timeout: SETTLE });
  await row.getByRole("button", { name: `Delete ${name}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText(`"${name}" deleted.`)).toBeVisible({ timeout: SETTLE });
});

test("collective agreements: add and delete", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/collective-agreements");
  await expect(page.getByTestId("collective-agreements")).toBeVisible({ timeout: SETTLE });
  const name = `E2E agreement ${Date.now()}`;
  const add = page.getByTestId("collective-agreement-add");
  await add.locator('input[name="name"]').fill(name);
  await add.getByRole("button", { name: "Add" }).click();
  await expect(page.getByText(`"${name}" added.`, { exact: false })).toBeVisible({ timeout: SETTLE });
  const row = page.getByTestId("collective-agreement-row").filter({ has: page.locator(`input[name="name"][value="${name}"]`) });
  await expect(row).toHaveCount(1, { timeout: SETTLE });
  await row.getByRole("button", { name: `Delete ${name}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText(`"${name}" deleted.`)).toBeVisible({ timeout: SETTLE });
});

async function createPolicy(page: Page, name: string) {
  await page.goto("/people/leave/sick-policies");
  const create = page.getByTestId("sick-policy-create");
  await expect(create).toBeVisible({ timeout: SETTLE });
  await create.locator('input[name="name"]').fill(name);
  await create.getByRole("button", { name: "Add policy" }).click();
  await page.waitForURL(/\/people\/leave\/sick-policies\/[^/]+$/, { timeout: SETTLE });
  await expect(page.getByTestId("sick-policy-editor")).toBeVisible({ timeout: SETTLE });
}

test("sick policy: a draft never activated can be deleted", async ({ page }) => {
  await signIn(page);
  const name = `E2E draft policy ${Date.now()}`;
  await createPolicy(page, name);
  await expect(page.getByTestId("sick-policy-problems")).toContainText("Add at least one stage.");
  await page.getByRole("button", { name: "Delete" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await page.waitForURL(/\/people\/leave\/sick-policies$/, { timeout: SETTLE });
  await expect(page.getByRole("link", { name })).toHaveCount(0);
});

test("sick policy: draft, check, activate, new version, archive", async ({ page }) => {
  await signIn(page);
  const name = `E2E policy ${Date.now()}`;
  await createPolicy(page, name);
  const editor = page.getByTestId("sick-policy-editor");

  // A rank no other policy has, and a scope few people have, so nothing clashes.
  await editor.locator('input[name="rank"]').fill(String(500 + (Date.now() % 400)));
  await editor.getByRole("button", { name: "Add stage" }).click();
  await editor.getByRole("button", { name: "Add stage" }).click();
  await editor.getByLabel("Stage 1 length").fill("20");
  await editor.getByLabel("Stage 1 pay").selectOption({ label: "Full pay" });
  await editor.getByLabel("Stage 2 unit").selectOption("MONTHS");
  await editor.getByLabel("Stage 2 length").fill("1");
  await editor.getByLabel("Stage 2 pay").selectOption({ label: "Half pay" });
  await editor.getByLabel("Scope kind").selectOption("EMPLOYMENT_TYPE");
  await editor.getByLabel("Scope value").selectOption("INTERN");
  await editor.getByRole("button", { name: "Add", exact: true }).click();
  await editor.getByLabel("Example days").fill("60");
  const example = page.getByTestId("sick-policy-example");
  await expect(example).toContainText("20 days in stage 1");
  await expect(example).toContainText("30 days in stage 2");
  await expect(page.getByText("10 days are past the last stage")).toBeVisible();

  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByText("Ready to activate.")).toBeVisible({ timeout: SETTLE });

  const activate = page.getByTestId("sick-policy-activate");
  await activate.getByLabel(/I have checked/).check();
  await activate.getByRole("button", { name: "Activate version 1" }).click();
  await expect(page.getByText("Version 1 is in force from today.")).toBeVisible({ timeout: SETTLE });
  const history = page.getByTestId("sick-policy-history");
  await expect(history).toContainText("Version 1 · In force");
  await expect(history).toContainText("20 working days at Full pay");
  await expect(history).toContainText("1 month at Half pay");

  // A new version copies the stages; discard it again.
  await page.getByRole("button", { name: "Start a new version" }).click();
  await expect(page.getByText("Version 2 started as a draft.")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("sick-policy-stage")).toHaveCount(2, { timeout: SETTLE });
  await page.getByRole("button", { name: "Discard draft" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard", exact: true }).click();
  await expect(page.getByText("Draft discarded.")).toBeVisible({ timeout: SETTLE });

  // Activated policies are kept; archive instead.
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
  await page.getByLabel("Archived (covers nobody)").check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Archived: it covers nobody now.")).toBeVisible({ timeout: SETTLE });
});

test("sick policy: template draft, download as a file, import it again", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now();
  const name = `E2E template ${stamp}`;
  await page.goto("/people/leave/sick-policies");
  const fromTemplate = page.getByTestId("sick-policy-template");
  await expect(fromTemplate).toBeVisible({ timeout: SETTLE });
  await fromTemplate.getByLabel("Template").selectOption({ label: "Civil Service" });
  await fromTemplate.getByPlaceholder("Civil Service (template)").fill(name);
  await fromTemplate.getByRole("button", { name: "Add from template" }).click();
  await page.waitForURL(/\/people\/leave\/sick-policies\/[^/]+$/, { timeout: SETTLE });
  const templateUrl = page.url();
  const editor = page.getByTestId("sick-policy-editor");
  await expect(page.getByTestId("sick-policy-origin")).toContainText("Template: Civil Service", { timeout: SETTLE });
  await expect(page.getByTestId("sick-policy-stage")).toHaveCount(3);
  // Every length is empty: it can't be activated as it came.
  await expect(editor.getByLabel("Stage 1 length")).toHaveValue("");
  await expect(page.getByTestId("sick-policy-problems")).toContainText("Full pay: give a length above 0");

  // Download the draft as a file.
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download draft as a file" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^sick-leave-policy-e2e-template-\d+-v1\.json$/);
  const file = JSON.parse(await readFile((await download.path())!, "utf8")) as { format: string; version: { stages: { payClass: string; length: number | null }[] } };
  expect(file.format).toBe("turhc-sick-leave-policy");
  expect(file.version.stages.map((stage) => [stage.payClass, stage.length])).toEqual([["Full pay", null], ["Half pay", null], ["No pay", null]]);

  // Fill it in and activate, ticking each section.
  await editor.locator('input[name="rank"]').fill(String(500 + (stamp % 400)));
  for (const [index, length] of [[1, "10"], [2, "10"], [3, "5"]] as const) await editor.getByLabel(`Stage ${index} length`).fill(length);
  await editor.getByLabel("Scope kind").selectOption("EMPLOYMENT_TYPE");
  await editor.getByLabel("Scope value").selectOption("INTERN");
  await editor.getByRole("button", { name: "Add", exact: true }).click();
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByText("Ready to activate.")).toBeVisible({ timeout: SETTLE });
  const activate = page.getByTestId("sick-policy-activate");
  await expect(activate.getByLabel(/I have checked/)).toHaveCount(0);
  for (const section of ["How it works", "Stages", "Who it covers"]) await activate.getByLabel(`${section} reviewed`).check();
  await activate.getByRole("button", { name: "Activate version 1" }).click();
  await expect(page.getByText("Version 1 is in force from today.")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("sick-policy-history")).toContainText("10 working days at Full pay");

  // Import the downloaded file as another policy, then delete it (never activated).
  const imported = `E2E imported ${stamp}`;
  await page.goto("/people/leave/sick-policies");
  const importForm = page.getByTestId("sick-policy-import");
  await importForm.getByLabel("Policy file").setInputFiles((await download.path())!);
  await importForm.getByPlaceholder("As in the file").fill(imported);
  await importForm.getByRole("button", { name: "Import" }).click();
  await page.waitForURL(/\/people\/leave\/sick-policies\/[^/]+$/, { timeout: SETTLE });
  await expect(page.getByTestId("sick-policy-origin")).toContainText("Imported from sick-leave-policy-e2e-template", { timeout: SETTLE });
  await expect(page.getByTestId("sick-policy-stage")).toHaveCount(3);
  await page.getByRole("button", { name: "Delete" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await page.waitForURL(/\/people\/leave\/sick-policies$/, { timeout: SETTLE });
  await expect(page.getByRole("link", { name: imported })).toHaveCount(0);

  // The activated template policy is kept; archive it.
  await page.goto(templateUrl);
  await page.getByLabel("Archived (covers nobody)").check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Archived: it covers nobody now.")).toBeVisible({ timeout: SETTLE });
});
