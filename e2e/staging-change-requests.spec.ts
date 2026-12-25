import { expect, test, type Page } from "playwright/test";

/**
 * Employee change requests on STAGING (anonymised copy; refreshed every run):
 * contacts save straight away; a personal change goes to HR and is applied on
 * approval; a bank change goes to payroll, can't be approved during the
 * 3-working-day wait, and can be rejected with a reason.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

// Middle name: other specs look people up by their display name (preferred / first + last).
const MIDDLE = `Etoe${Date.now().toString(36)}`;

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("employee updates contacts and asks for a personal and a bank change", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  await page.goto("/me");
  const panel = page.getByTestId("my-details-changes").filter({ visible: true }).first();
  await expect(panel).toBeVisible();

  // Withdraw anything left over, so the buttons are free.
  for (let i = 0; i < 3; i += 1) {
    const withdraw = page.getByTestId("my-change-requests").filter({ visible: true }).first().getByRole("button", { name: "Withdraw" });
    if ((await withdraw.count()) === 0) break;
    await withdraw.first().click();
    await expect(page.getByText("Request withdrawn.")).toBeVisible();
    await page.reload();
  }

  await panel.getByRole("button", { name: "Edit contact details" }).click();
  const contact = page.getByTestId("contact-details-form");
  // A contact needs a name or a phone (v0.81: several contacts per person).
  if (!(await contact.locator("#emergencyContactName").inputValue()).trim()) {
    await contact.locator("#emergencyContactName").fill("Staging Sibling");
  }
  await contact.locator("#emergencyContactRelationship").fill("Sibling");
  await contact.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Contact details saved|Nothing to change/)).toBeVisible();

  await panel.getByRole("button", { name: "Change personal details" }).click();
  const personal = page.getByTestId("personal-change-form");
  await personal.locator("#middleName").fill(MIDDLE);
  await personal.getByRole("button", { name: "Send to HR" }).click();
  await expect(page.getByText("Sent to HR.", { exact: false })).toBeVisible();

  await page.reload();
  // One button; "Change an account" is the default choice: the main one is
  // replaced; only banks with a routing code are listed.
  await panel.getByTestId("bank-update").click();
  const bank = page.getByTestId("bank-change-form").filter({ visible: true }).first();
  const modes = bank.getByTestId("bank-mode");
  if (await modes.count()) await bank.getByTestId("bank-mode-replace").click();
  await expect(bank.locator("#a0_financialInstitutionId option")).not.toHaveCount(1);
  await expect(bank.locator("#a0_financialInstitutionId")).not.toContainText("Other");
  await bank.locator("#a0_financialInstitutionId").selectOption({ index: 1 });
  await bank.locator("#a0_accountHolderName").fill("E2E Test");
  await bank.locator("#a0_accountNumber").fill("123456789");
  await bank.locator("#a0_accountNumberConfirm").fill("123456789");
  // The supporting document is required: sending without it is refused by the browser.
  await bank.getByRole("button", { name: "Send to payroll" }).click();
  await expect(page.getByText("Sent to payroll.", { exact: false })).toHaveCount(0);
  await bank.locator("#bankDocument").setInputFiles({
    name: "bank-letter.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n", "latin1"),
  });
  await bank.getByRole("button", { name: "Send to payroll" }).click();
  await expect(page.getByText("Sent to payroll.", { exact: false })).toBeVisible();

  await page.reload();
  const list = page.getByTestId("my-change-requests").filter({ visible: true }).first();
  await expect(list).toContainText("Change an account");
  await expect(list).toContainText("••••6789");
  await expect(list).toContainText("bank-letter.pdf");
  await expect(list).toContainText("payroll can approve from");
  await expect(list).not.toContainText("123456789");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/change-requests-me.png`, fullPage: true });

  // Download my data: own record as JSON, no full bank number.
  const response = await page.request.get("/me/export");
  expect(response.status()).toBe(200);
  const exported = await response.json();
  expect(exported.profile.employeeNumber).toBeTruthy();
  expect(JSON.stringify(exported)).not.toContain("123456789");
});

test("HR approves the personal change; it's applied", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/people/change-requests");
  const row = page.getByRole("row").filter({ hasText: MIDDLE, visible: true }).first();
  await expect(row).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/change-requests-hr.png`, fullPage: true });
  await row.getByTestId("decide-row").click();
  const panel = page.getByTestId("home-decision-panel");
  await expect(panel.getByTestId("home-change-lines")).toContainText(MIDDLE);
  await panel.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Approved and applied.")).toBeVisible();
});

test("payroll can't approve a bank change during the wait, and rejects it", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/payroll/bank-changes");
  const row = page.getByTestId("change-request-row").filter({ hasText: "••••6789", visible: true }).first();
  await expect(row).toBeVisible();
  await expect(row.getByRole("button", { name: "Approve and apply" })).toBeDisabled();
  await expect(row).toContainText("Change an account");
  const doc = row.getByTestId("change-request-document");
  await expect(doc).toContainText("bank-letter.pdf");
  expect((await page.request.get((await doc.getAttribute("href"))!)).status()).toBe(200);
  await expect(row).toContainText("Can be approved from");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/change-requests-bank.png`, fullPage: true });
  await row.getByRole("button", { name: "Reject…" }).click();
  await row.getByLabel("Reason").fill("E2E check: not a real change.");
  await row.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(page.getByText("Rejected; the employee has been told why.")).toBeVisible();
});

test("the employee sees both decisions and the new middle name", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  await page.goto("/me");
  const list = page.getByTestId("my-change-requests").filter({ visible: true }).first();
  await expect(list).toContainText("Approved");
  await expect(list).toContainText("Not approved");
  await expect(list).toContainText("E2E check: not a real change.");
  await expect(page.locator("#record").filter({ visible: true }).first()).toContainText(MIDDLE);
});

test("the employee adds another account with a fixed amount, then withdraws it", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  await page.goto("/me");
  const panel = page.getByTestId("my-details-changes").filter({ visible: true }).first();
  await panel.getByTestId("bank-update").click();
  const bank = page.getByTestId("bank-change-form").filter({ visible: true }).first();
  await bank.getByTestId("bank-mode-add").click();
  await expect(page.getByRole("dialog").filter({ visible: true }).first()).toContainText("Keep your current accounts");
  await bank.locator("#a0_fixedAmount").fill("250");
  await bank.locator("#a0_financialInstitutionId").selectOption({ index: 1 });
  await bank.locator("#a0_accountHolderName").fill("E2E Test");
  await bank.locator("#a0_accountNumber").fill("987654321");
  await bank.locator("#a0_accountNumberConfirm").fill("987654321");
  await bank.locator("#bankDocument").setInputFiles({
    name: "credit-union-letter.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n", "latin1"),
  });
  await bank.getByRole("button", { name: "Send to payroll" }).click();
  await expect(page.getByText("Sent to payroll.", { exact: false })).toBeVisible();
  await page.reload();
  const list = page.getByTestId("my-change-requests").filter({ visible: true }).first();
  await expect(list).toContainText("Add an account");
  await expect(list).toContainText("••••4321 (250.00 each pay)");
  const row = list.locator("li").filter({ hasText: "Add an account" }).first();
  await row.getByRole("button", { name: "Withdraw" }).click();
  await expect(page.getByText(/withdrawn/i).first()).toBeVisible({ timeout: 30_000 });
});
