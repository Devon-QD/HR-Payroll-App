import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Records & Governance R3b on STAGING (staging data only; never production):
 *  - the Requisition route is edited in Settings → Approvals (the HR officer)
 *  - a requisition reference with lines is submitted for approval
 *  - HR finds it in To do, opens it without any Registry role and approves it
 * Screenshots of the new screens go to E2E_BASELINE_DIR when set.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
// Not the admin: the admin raises the requisition and cannot approve their own.
const HR = process.env.E2E_REGISTRY_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !HR || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const TYPE = `E2E Requisition ${RUN}`;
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
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/registry-r3b-${name}.png`, fullPage: true });
}

async function chooseOption(page: Page, selector: string, text: string) {
  const select = page.locator(selector).filter({ visible: true }).first();
  const value = await select.evaluate((el, wanted) => [...(el as HTMLSelectElement).options].find((o) => o.text.includes(wanted))?.value ?? null, text);
  expect(value, `${text} is offered`).not.toBeNull();
  await select.selectOption(value!);
}

test("the admin sends requisitions to the HR officer in Approvals", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings/approvals/registry.requisition");
  await expect(page.getByTestId("policy-editor")).toBeVisible({ timeout: SETTLE });
  // One named officer, so the person who raises it is never the only one who could decide.
  const who = page.getByTestId("policy-editor").locator("ol > li select").first();
  await who.selectOption((await who.locator("option").filter({ hasText: /^Senior Human Resource Officer/ }).first().getAttribute("value"))!);
  await page.getByLabel("Why it is changing (optional)").fill(`E2E ${RUN}: requisitions go to the HR officer`);
  await shot(page, "route");
  await page.getByRole("button", { name: "Save and use now" }).click();
  await expect(page.getByText(/^Saved\. New requests follow it now/).first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("policy-sentence")).toContainText("approve", { timeout: SETTLE });
});

test("the admin raises a requisition with lines and submits it", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings/registry/types/new");
  await page.locator('input[name="name"]').first().fill(TYPE);
  await page.locator('input[name="code"]').first().fill(`R${RUN}`);
  await page.locator('input[name="startsWith"]').first().fill(`R${RUN}`);
  await chooseOption(page, 'select[name="recordKind"]', "Requisition");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: 20_000 });

  await page.goto("/registry/new");
  await chooseOption(page, 'select[name="referenceTypeId"]', TYPE);
  const fields = page.getByTestId("requisition-fields").first();
  await expect(fields).toBeVisible({ timeout: 15_000 });
  await fields.locator('input[name="supplier"]').fill(`Office Supplies ${RUN}`);
  await fields.locator('input[name="budgetCode"]').fill("IT-2026");
  await page.locator('input[name="subject"]').first().fill(`Laptops for the Registry ${RUN}`);
  await page.locator('textarea[name="description"]').first().fill(`Staging check ${RUN}`);
  await shot(page, "generate");
  await page.getByRole("button", { name: "Generate & Register" }).first().click();
  await expect(page.getByTestId("issued-reference").filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "View record" }).first().click();
  await page.waitForURL((url) => /^\/registry\/[^/]+$/.test(url.pathname) && url.pathname !== "/registry/new", { timeout: 20_000 });
  recordId = new URL(page.url()).pathname.split("/").pop()!;

  const form = page.getByTestId("requisition-lines-form");
  await form.getByLabel("Line 1: what is needed").fill("Laptop");
  await form.getByLabel("Line 1: quantity").fill("2");
  await form.getByLabel("Line 1: unit price").fill("4500");
  await form.getByRole("button", { name: "Add line" }).click();
  await form.getByLabel("Line 2: what is needed").fill("Laptop bag");
  await form.getByLabel("Line 2: quantity").fill("2");
  await form.getByLabel("Line 2: unit price").fill("150.50");
  await expect(page.getByTestId("requisition-draft-total")).toHaveText("9301.00");
  await form.getByRole("button", { name: "Save lines" }).click();
  await expect(page.getByTestId("requisition-total")).toContainText("9301.00", { timeout: SETTLE });
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await expect(page.getByTestId("requisition-status")).toHaveText("Awaiting approval", { timeout: SETTLE });
  await expect(page.getByTestId("governed-stages")).toBeVisible();
  // The requester cannot approve their own.
  await expect(page.getByTestId("governed-decision")).toHaveCount(0);
  await shot(page, "submitted");
});

test("HR finds it in To do and approves it", async ({ browser }) => {
  expect(recordId, "the requisition was raised").not.toBe("");
  const page = await signIn(browser, HR);
  await page.goto("/notifications");
  const item = page.locator(`[data-item-key^="requisition:${recordId}:"]`).filter({ visible: true }).first();
  await expect(item).toBeVisible({ timeout: SETTLE });
  await page.goto(`/registry/approvals/${recordId}`);
  await expect(page.getByTestId("requisition-lines")).toContainText("Laptop bag", { timeout: SETTLE });
  const decision = page.getByTestId("governed-decision");
  await decision.locator("textarea").first().fill("Within budget");
  await decision.getByRole("button", { name: /^approve/i }).click();
  await expect(page.getByTestId("requisition-status")).toHaveText("Approved", { timeout: SETTLE });
  await expect(page.getByTestId("governed-stages")).toContainText("Within budget");
  await shot(page, "approved");
  await page.goto("/notifications");
  await expect(page.locator(`[data-item-key^="requisition:${recordId}:"]`).filter({ visible: true })).toHaveCount(0);
});
