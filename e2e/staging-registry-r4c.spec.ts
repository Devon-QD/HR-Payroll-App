import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Records & Governance R4c on STAGING (staging data only; never production):
 *  - an approved amount on a reference shows a Funds card; spending recorded reduces what is available
 *  - a document template is filled from the reference and opened for printing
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
const TYPE = `E2E Decision ${RUN}`;
let recordId = "";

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
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/registry-r4c-${name}.png`, fullPage: true });
}

async function chooseOption(page: Page, selector: string, text: string) {
  const select = page.locator(selector).filter({ visible: true }).first();
  const value = await select.evaluate((el, wanted) => [...(el as HTMLSelectElement).options].find((o) => o.text.includes(wanted))?.value ?? null, text);
  expect(value, `${text} is offered`).not.toBeNull();
  await select.selectOption(value!);
}

test("an approved amount tracks spending in the Funds card", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings/registry/types/new");
  await page.locator('input[name="name"]').first().fill(TYPE);
  await page.locator('input[name="code"]').first().fill(`F${RUN}`);
  await page.locator('input[name="startsWith"]').first().fill(`F${RUN}`);
  await page.getByRole("button", { name: /More options/ }).click();
  await page.locator('select[name="trackingMode"]').filter({ visible: true }).first().selectOption("TRACKING");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: 20_000 });

  await page.goto("/registry/new");
  await chooseOption(page, 'select[name="referenceTypeId"]', TYPE);
  await page.locator('input[name="subject"]').first().fill(`Consultancy ceiling ${RUN}`);
  await page.locator('textarea[name="description"]').first().fill(`Staging check ${RUN}`);
  await page.getByRole("button", { name: "Generate & Register" }).first().click();
  await expect(page.getByTestId("issued-reference").filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "View record" }).first().click();
  await page.waitForURL((url) => /^\/registry\/[^/]+$/.test(url.pathname) && url.pathname !== "/registry/new", { timeout: 20_000 });
  recordId = new URL(page.url()).pathname.split("/").pop()!;

  await page.goto(`/registry/${recordId}/edit`);
  await page.locator('input[name="approvedAmount"]').fill("5000");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(new RegExp(`/registry/${recordId}$`), { timeout: SETTLE });

  const funds = page.getByTestId("record-funds");
  await expect(page.getByTestId("funds-available")).toContainText("5,000.00", { timeout: SETTLE });
  await funds.getByRole("button", { name: "Record spending" }).click();
  const form = page.getByTestId("add-expenditure");
  await form.locator('input[name="amount"]').fill("1200");
  await form.locator('input[name="description"]').fill(`Consultant first stage ${RUN}`);
  await form.locator('input[name="paymentReference"]').fill(`PV/${RUN}`);
  await form.getByRole("checkbox", { name: /Reconciled/ }).check();
  await shot(page, "funds-form");
  await form.getByRole("button", { name: "Record spending" }).click();
  await expect(page.getByText("Spending recorded.").first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("funds-available")).toContainText("3,800.00", { timeout: SETTLE });
  await expect(page.getByTestId("funds-spent")).toContainText("1,200.00");
  await expect(page.getByTestId("funds-expenditures")).toContainText("Reconciled");
  await shot(page, "funds");
});

test("a document template is filled from the reference and opened for printing", async ({ browser }) => {
  test.skip(!recordId, "needs the reference from the previous test");
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings/registry/templates/new");
  const form = page.getByTestId("template-form");
  await form.locator('input[name="name"]').fill(`E2E memo ${RUN}`);
  await form.locator('textarea[name="body"]').fill(`MEMO {{reference}}\nSubject: {{subject}}\nApproved: {{approved_amount}}\nFunding: {{funding_source}}`);
  await form.getByRole("button", { name: "Save template" }).click();
  await page.waitForURL(/\/settings\/registry\/templates$/, { timeout: SETTLE });
  await expect(page.getByTestId("template-list")).toContainText(`E2E memo ${RUN}`);

  await page.goto(`/registry/${recordId}`);
  await page.getByTestId("record-documents").getByRole("link", { name: `E2E memo ${RUN}` }).click();
  await page.waitForURL(/\/document\//, { timeout: SETTLE });
  const document = page.getByTestId("registry-document");
  await expect(document).toContainText(`Subject: Consultancy ceiling ${RUN}`);
  await expect(document).toContainText("5,000.00");
  await expect(page.getByTestId("document-print")).toBeEnabled();
  await shot(page, "document");

  // Requiring a field with no value stops printing until it is filled in.
  await page.goto("/settings/registry/templates");
  await page.getByTestId("template-list").getByRole("link", { name: `E2E memo ${RUN}` }).click();
  await page.getByTestId("template-form").getByRole("checkbox", { name: "funding_source" }).check();
  await page.getByTestId("template-form").getByRole("button", { name: "Save template" }).click();
  await page.waitForURL(/\/settings\/registry\/templates$/, { timeout: SETTLE });
  await page.goto(`/registry/${recordId}`);
  await page.getByTestId("record-documents").getByRole("link", { name: `E2E memo ${RUN}` }).click();
  await expect(page.getByTestId("document-missing")).toContainText("Funding source", { timeout: SETTLE });
  await expect(page.getByTestId("document-print")).toBeDisabled();
});
