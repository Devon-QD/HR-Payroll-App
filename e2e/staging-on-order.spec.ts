import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * On order on STAGING: a requisition names a stock item and a laptop, someone
 * else approves it, part of it is received, the rest is closed. The stock it
 * adds is taken off again at the end by reversing the receipt.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_REGISTRY_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;
const RUN = Date.now().toString(36).toUpperCase().slice(-6);

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !APPROVER || !PASSWORD, "staging only");
test.setTimeout(300_000);

async function signIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  return page;
}

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/on-order-${name}.png`, fullPage: true });
};
const phone = async (page: Page, name: string) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, `${name}-phone`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name} fits a phone`).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
};

test("order a stock item and a laptop, receive part, and close the rest", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);

  // Requisitions go to HR, so someone other than the admin can approve this one.
  await page.goto("/settings/approvals");
  await page.getByTestId("approval-policies").getByRole("button", { name: "Requisition", exact: true }).click();
  await page.getByTestId("edit-policy-route").click();
  await page.waitForURL(/registry-requisition$/, { timeout: SETTLE });
  await page.getByLabel("Step 1: who").selectOption("CAPABILITY");
  await page.getByLabel("Step 1: permission").selectOption("leave.manage");
  await page.getByPlaceholder("e.g. GM signs off vacation over 10 days").fill(`E2E ${RUN}: orders go to HR`);
  await page.getByTestId("save-policy-draft").click();
  await page.getByTestId("activate-policy").click({ timeout: SETTLE });
  await expect(page.getByText(/is now active/).first()).toBeVisible({ timeout: SETTLE });

  await page.goto("/settings/registry/types/new");
  await page.locator('input[name="name"]').first().fill(`E2E Order ${RUN}`);
  await page.locator('input[name="code"]').first().fill(`O${RUN}`);
  await page.locator('input[name="startsWith"]').first().fill(`O${RUN}`);
  await page.locator('select[name="recordKind"]').filter({ visible: true }).first().selectOption("REQUISITION");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: SETTLE });

  await page.goto("/registry/new");
  await page.locator('select[name="referenceTypeId"]').filter({ visible: true }).first().selectOption({ label: `E2E Order ${RUN}` });
  await page.locator('input[name="subject"]').first().fill(`Supplies and a laptop ${RUN}`);
  await page.locator('textarea[name="description"]').first().fill("Staging check");
  await page.getByRole("button", { name: "Generate & Register" }).first().click();
  await expect(page.getByTestId("issued-reference").filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });
  await page.getByRole("button", { name: "View record" }).first().click();
  await page.waitForURL((url) => /^\/registry\/(?!new)[^/]+$/.test(url.pathname), { timeout: SETTLE });
  const recordId = new URL(page.url()).pathname.split("/").pop()!;

  // Choosing a stock item from the list links the line and brings its unit.
  const form = page.getByTestId("requisition-lines-form");
  const option = await form.locator("#requisition-stock-items option").first().getAttribute("value");
  await form.getByLabel("Line 1: what is needed").fill(option!);
  await expect(form.getByTestId("line-stock-item")).toBeVisible();
  const item = await form.getByLabel("Line 1: what is needed").inputValue();
  await form.getByLabel("Line 1: quantity").fill("10");
  await form.getByLabel("Line 1: unit price").fill("25");
  await form.getByRole("button", { name: "Add line" }).click();
  await form.getByLabel("Line 2: what is needed").fill("Laptop");
  await form.getByLabel("Line 2: quantity").fill("2");
  await form.getByLabel("Line 2: unit price").fill("4500");
  await form.getByLabel("Line 2: goes on the asset register").check();
  await shot(page, "lines");
  await form.getByRole("button", { name: "Save lines" }).click();
  await expect(page.getByTestId("requisition-total")).toContainText("9250.00", { timeout: SETTLE });
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await expect(page.getByTestId("requisition-status")).toHaveText("Awaiting approval", { timeout: SETTLE });

  const hr = await signIn(browser, APPROVER);
  await hr.goto(`/registry/approvals/${recordId}`);
  await hr.getByTestId("requisition-decision").getByRole("button", { name: "Approve" }).click();
  await expect(hr.getByTestId("requisition-status")).toHaveText("Approved", { timeout: SETTLE });
  await hr.context().close();

  await page.goto(`/registry/approvals/${recordId}`);
  await page.getByRole("link", { name: "Receive delivery" }).or(page.getByRole("button", { name: "Receive delivery" })).first().click();
  const order = page.getByTestId("open-order");
  await expect(order.getByTestId("order-line")).toHaveCount(2, { timeout: SETTLE });
  await shot(page, "order");
  await phone(page, "order");

  // Four of the ten came.
  await order.getByRole("link", { name: "Receive supplies" }).or(order.getByRole("button", { name: "Receive supplies" })).first().click();
  await expect(page.getByTestId("receive-order-note")).toBeVisible({ timeout: SETTLE });
  const quantity = page.getByLabel(`Quantity of ${item}`);
  await expect(quantity).toHaveValue("10");
  await quantity.fill("4");
  await shot(page, "receive");
  await phone(page, "receive");
  await page.getByTestId("movement-form-receive").locator('button[type="submit"]').click();
  await page.waitForURL(/\/assets\/inventory\/movements\/[^/]+$/, { timeout: SETTLE });
  const receipt = page.url();

  await page.goto(`/assets/inventory/orders?order=${recordId}`);
  const supplies = page.getByTestId("order-line").first();
  await expect(supplies).toContainText("to come", { timeout: SETTLE });
  await expect(supplies).toContainText("arrived");
  await page.goto("/assets/attention?view=orders");
  await expect(page.getByTestId("open-order").first()).toBeVisible({ timeout: SETTLE });
  await shot(page, "all-orders");
  await phone(page, "all-orders");

  // The laptop is entered from the order, already filled in.
  await page.goto(`/assets/inventory/orders?order=${recordId}`);
  await page.getByTestId("order-line").nth(1).getByText("Enter serial numbers").click();
  await expect(page.getByTestId("order-line-note")).toContainText("2 still to come", { timeout: SETTLE });
  const bulk = page.getByTestId("bulk-receive-form");
  await expect(bulk.locator('input[name="purchaseCost"]')).toHaveValue("4500.00");
  await bulk.locator('input[name="modelName"]').fill(`Order laptop ${RUN}`);
  await bulk.locator('textarea[name="serialNumbers"]').fill(`ORD-${RUN}-1`);
  await bulk.getByRole("button", { name: "Submit for review" }).click();
  await page.waitForURL(/\/assets\/(drafts|attention\?view=entries)/, { timeout: SETTLE });
  await page.goto(`/assets/inventory/orders?order=${recordId}`);
  await expect(page.getByTestId("order-line").nth(1)).toContainText("waiting for a second person", { timeout: SETTLE });

  // The rest of the supplies isn't coming.
  await page.getByTestId("order-line").first().getByRole("button", { name: /isn't coming/ }).click();
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: "Take it off" }).click();
  await expect(page.getByTestId("order-line").first()).toContainText("The rest is not coming", { timeout: SETTLE });

  // Put staging's stock back as it was.
  await page.goto(receipt);
  await page.getByRole("button", { name: "Reverse" }).click();
  await page.getByLabel("Why it is being reversed").fill("E2E clean up");
  await page.getByTestId("reverse-movement").getByRole("button", { name: "Reverse" }).click();
  await page.getByRole("dialog").or(page.getByRole("alertdialog")).getByRole("button", { name: "Reverse" }).last().click();
  await page.waitForURL((url) => url.href !== receipt, { timeout: SETTLE });
});
