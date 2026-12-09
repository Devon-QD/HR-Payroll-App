import { expect, test, type Page } from "playwright/test";

/**
 * Records & Governance R1 on STAGING (staging data only; never production):
 *  - an issuing authority that ignores separators when checking duplicates
 *  - a reference type issued by another authority (no numbering needed)
 *  - registering an existing external number; the same number typed with
 *    other separators is flagged as a duplicate before saving
 *  - reserving two numbers: one is released (retired), one is used
 *  - legal hold disables delete; lifting it enables it again
 *  - delete moves to the recycle bin (hidden from the register), restore
 *    brings it back; released and deleted numbers are never reissued
 * Screenshots of the new screens go to E2E_BASELINE_DIR when set.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const AUTHORITY = `E2E Council ${RUN}`;
const EXT_TYPE = `E2E Council Minute ${RUN}`;
const INT_TYPE = `E2E R1 Note ${RUN}`;
const PREFIX = `R${RUN}`;
const EXT_NUMBER = `ECM-${RUN}/2026`;

const reserved: { reference: string; href: string }[] = [];

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/registry-r1-${name}.png`, fullPage: true });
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

/** Opens a lifecycle dialog by its button, fills the reason and confirms. */
async function confirmDialog(page: Page, trigger: string, confirm: string, reason?: string) {
  await page.getByRole("button", { name: trigger, exact: true }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  if (reason) await dialog.locator('textarea[name="reason"]').fill(reason);
  await dialog.getByRole("button", { name: confirm, exact: true }).click();
}

test("the Registry is on and an authority is added that ignores separators", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings/registry");
  const toggle = page.locator('input[name="enabled"]').first();
  if (!(await toggle.isChecked())) {
    await toggle.check();
    await page.getByRole("button", { name: "Save", exact: true }).first().click();
    await expect(page.getByText("Registry is on.").first()).toBeVisible({ timeout: 15_000 });
  }
  await page.goto("/settings/registry/lists");
  await expect(page.getByRole("heading", { name: "Authorities and categories" }).first()).toBeVisible();
  // The last authority form is the empty "Add" row.
  const add = page.locator("form").filter({ has: page.locator('select[name="normalization"]') }).filter({ visible: true }).last();
  await add.locator('input[name="name"]').fill(AUTHORITY);
  await add.locator('input[name="code"]').fill(`EC${RUN}`);
  await add.locator('select[name="kind"]').selectOption("EXECUTIVE_COUNCIL");
  await add.locator('select[name="normalization"]').selectOption("IGNORE_SEPARATORS");
  await add.getByRole("button", { name: "Add" }).click();
  await expect(page.locator(`input[name="name"][value="${AUTHORITY}"]`).first()).toBeAttached({ timeout: 15_000 });
  await shot(page, "authorities");
});

test("a type issued by another authority is ready without any numbering", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings/registry/types/new");
  await page.locator('input[name="name"]').first().fill(EXT_TYPE);
  await page.locator('input[name="code"]').first().fill(`X${RUN}`);
  await page.locator('label:has(input[name="_issuerMode"][value="EXTERNAL"])').first().click();
  await expect(page.getByText("Not needed: another authority issues these numbers.").first()).toBeVisible();
  await shot(page, "external-type");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: 20_000 });
  const row = page.getByRole("listitem").filter({ hasText: EXT_TYPE }).filter({ visible: true }).first();
  await expect(row).toContainText("In use");

  // An internal type for the reservations below.
  await page.goto("/settings/registry/types/new");
  await page.locator('input[name="name"]').first().fill(INT_TYPE);
  await page.locator('input[name="code"]').first().fill(`I${RUN}`);
  await page.locator('input[name="startsWith"]').first().fill(PREFIX);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: 20_000 });
});

test("an external number is registered once; other separators are flagged as a duplicate", async ({ page }) => {
  await signIn(page);
  await page.goto("/registry/new?mode=register");
  await chooseOption(page, 'select[name="referenceTypeId"]', EXT_TYPE);
  await chooseOption(page, 'select[name="issuingAuthorityId"]', AUTHORITY);
  await page.locator('input[name="referenceNumber"]').first().fill(EXT_NUMBER);
  await page.locator('input[name="subject"]').first().fill(`Council minute on fleet renewal ${RUN}`);
  await shot(page, "register-existing");
  await page.getByRole("button", { name: "Register reference" }).first().click();
  await expect(page.getByTestId("registered-reference").filter({ visible: true })).toHaveText(EXT_NUMBER, { timeout: 20_000 });

  await page.goto("/registry/new?mode=register");
  await chooseOption(page, 'select[name="referenceTypeId"]', EXT_TYPE);
  await chooseOption(page, 'select[name="issuingAuthorityId"]', AUTHORITY);
  await page.locator('input[name="referenceNumber"]').first().fill(`ecm ${RUN} 2026`);
  await expect(page.locator("#duplicate-note")).toContainText("is already registered", { timeout: 15_000 });
  await shot(page, "duplicate-warning");
  await page.locator('input[name="subject"]').first().fill(`Second attempt ${RUN}`);
  await page.getByRole("button", { name: "Register reference" }).first().click();
  await expect(page.getByTestId("registered-reference")).toHaveCount(0);
  await expect(page.getByText(/already/).filter({ visible: true }).first()).toBeVisible();
});

test("two numbers are reserved; one is released and one is used", async ({ page }) => {
  await signIn(page);
  await page.goto("/registry/new?mode=batch");
  await chooseOption(page, 'select[name="referenceTypeId"]', INT_TYPE);
  await page.locator('input[name="count"]').first().fill("2");
  await page.locator('input[name="subject"]').first().fill(`Reserved for the Board pack ${RUN}`);
  await page.getByRole("button", { name: "Reserve", exact: true }).first().click();
  await expect(page.getByText("References reserved").first()).toBeVisible({ timeout: 20_000 });
  const links = page.getByRole("status").getByRole("link");
  await expect(links).toHaveCount(2);
  for (const link of await links.all()) reserved.push({ reference: (await link.textContent())!.trim(), href: (await link.getAttribute("href"))! });
  expect(reserved[0]!.reference.startsWith(PREFIX)).toBe(true);
  await shot(page, "reserved");

  await page.goto(reserved[0]!.href);
  await confirmDialog(page, "Release", "Release", "Not needed after all");
  await expect(page.getByText(/Reservation released/).first()).toBeVisible({ timeout: 15_000 });

  await page.goto(reserved[1]!.href);
  await page.getByRole("button", { name: "Use reservation" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('input[name="subject"]').fill(`Board pack cover note ${RUN}`);
  await dialog.getByRole("button", { name: "Issue it" }).click();
  await expect(page.getByText(`${reserved[1]!.reference} is now issued.`).first()).toBeVisible({ timeout: 15_000 });
});

test("legal hold blocks delete; delete moves to the recycle bin and restore brings it back", async ({ page }) => {
  await signIn(page);
  await page.goto(reserved[1]!.href);
  await confirmDialog(page, "Legal hold", "Place hold", "Audit query on the Board pack");
  await expect(page.getByRole("button", { name: "Delete", exact: true }).filter({ visible: true }).first()).toBeDisabled({ timeout: 15_000 });
  await shot(page, "legal-hold");
  await confirmDialog(page, "Lift legal hold", "Lift hold", "Audit query closed");
  await expect(page.getByRole("button", { name: "Delete", exact: true }).filter({ visible: true }).first()).toBeEnabled({ timeout: 15_000 });

  await confirmDialog(page, "Delete", "Move to recycle bin", "Raised in error during the staging check");
  await page.waitForURL(/\/registry$/, { timeout: 20_000 });
  await page.goto(`/registry?query=${encodeURIComponent(reserved[1]!.reference)}`);
  await expect(page.getByText(reserved[1]!.reference).filter({ visible: true })).toHaveCount(0, { timeout: 15_000 });
  await page.goto(`/registry?view=bin&query=${encodeURIComponent(reserved[1]!.reference)}`);
  await expect(page.getByText(reserved[1]!.reference).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await shot(page, "recycle-bin");

  await page.goto(reserved[1]!.href);
  await page.getByRole("button", { name: /Restore/ }).first().click();
  await expect(page.getByText("Restored to the register.").first()).toBeVisible({ timeout: 15_000 });
  await page.goto(`/registry?query=${encodeURIComponent(reserved[1]!.reference)}`);
  await expect(page.getByText(reserved[1]!.reference).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
});

test("released and used numbers are never issued again", async ({ page }) => {
  await signIn(page);
  await page.goto("/registry/new?mode=batch");
  await chooseOption(page, 'select[name="referenceTypeId"]', INT_TYPE);
  await page.locator('label:has-text("Issue them now") input[type="radio"]').check();
  await page.locator('input[name="count"]').first().fill("1");
  await page.locator('input[name="subject"]').first().fill(`After the reservations ${RUN}`);
  await page.getByRole("button", { name: "Issue all" }).first().click();
  await expect(page.getByText("References issued").first()).toBeVisible({ timeout: 20_000 });
  const next = (await page.getByRole("status").getByRole("link").first().textContent())!.trim();
  const tail = (ref: string) => Number(ref.split(/[^0-9]+/).filter(Boolean).pop());
  expect(tail(next)).toBe(tail(reserved[1]!.reference) + 1);

  await page.goto("/registry");
  await shot(page, "register");
});
