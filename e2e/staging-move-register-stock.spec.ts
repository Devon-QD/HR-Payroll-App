import { expect, test, type Page } from "playwright/test";

/**
 * Moving assets between registers, and stock looked after by a register, on
 * STAGING: everything of a kind moves in one step, one ticked asset moves on
 * its own; toner goes under ICT, and someone given ICT reaches the toner and
 * nothing else, loses cost and changes on View only, and loses it once taken off.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_NAME = process.env.E2E_EMPLOYEE_NAME ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const STAMP = Date.now().toString(36);
const SOAP = `E2E soap ${STAMP}`;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(120_000);
test.use({ actionTimeout: 15_000 });

let tonerUrl = "";
let soapUrl = "";

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/move-stock-${name}.png`, fullPage: true });
};
const missing = (page: Page) => expect(page.getByText("Page not found").first()).toBeVisible({ timeout: 15_000 });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function openIct(page: Page) {
  await page.goto("/assets/access");
  const card = page.getByTestId("register-access-card").filter({ hasText: /^ICT/, visible: true }).first();
  const panel = page.getByTestId("register-access-panel");
  await expect(async () => {
    await card.getByRole("button", { name: /who manages/ }).click({ timeout: 2_000 });
    await expect(panel).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  return panel;
}

async function saveAccess(page: Page) {
  const panel = page.getByTestId("register-access-panel");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/^Saved who manages/).first()).toBeVisible({ timeout: 15_000 });
  await expect(panel).toHaveCount(0);
}

async function addItem(page: Page, name: string, category: string) {
  await page.goto("/assets/inventory/items/new");
  await page.locator("#item-name").fill(name);
  const option = page.locator("#item-category option", { hasText: category }).first();
  await page.locator("#item-category").selectOption((await option.getAttribute("value"))!);
  await page.getByRole("button", { name: "Add item" }).click();
  await page.waitForURL(/\/assets\/inventory\/items\/(?!new)[^/?]+$/, { timeout: 30_000 });
  return new URL(page.url()).pathname;
}

test("a whole kind moves in one step; one ticked asset moves on its own", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/assets");
  const row = page.getByRole("link", { name: /^Open .*LaserJet/ }).filter({ visible: true }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  const id = new URL(`https://x${await row.getAttribute("href")}`).searchParams.get("asset")!;
  const dialog = page.getByTestId("move-register-dialog");

  const openWindow = async () => {
    await page.goto(`/assets/${id}`);
    await expect(async () => {
      await page.getByRole("button", { name: "Asset actions" }).filter({ visible: true }).first().click({ timeout: 2_000 });
      await page.getByRole("menuitem", { name: "Move to another register" }).click({ timeout: 2_000 });
      await expect(dialog).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
  };
  await openWindow();
  // The copied data may have it in ICT already: put its kind somewhere else first.
  const now = dialog.getByText(/ · now: /);
  await expect(now).toBeVisible();
  if (/now: ICT$/.test((await now.innerText()).trim())) {
    await dialog.getByRole("button", { name: "Facilities", exact: true }).click();
    await dialog.getByRole("button", { name: "Move to Facilities" }).click();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });
    await openWindow();
  }
  await dialog.getByRole("button", { name: "ICT", exact: true }).click();
  await expect(dialog.getByRole("radio", { name: /^Everything in Printers/ })).toBeChecked();
  await expect(dialog.getByTestId("move-register-summary")).toContainText("ICT");
  await shot(page, "window");
  await dialog.getByRole("button", { name: "Move to ICT" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });

  await page.goto("/assets");
  await page.locator("#ec-context-dock").getByRole("group", { name: "Registers", exact: true }).getByRole("link", { name: /^ICT/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "ICT" })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(`a[href*="asset=${id}"]`).filter({ visible: true }).first()).toBeVisible();

  // One ticked asset, on its own, from the list.
  await page.getByRole("checkbox", { name: /^Select (?!all rows)/ }).filter({ visible: true }).first().click();
  await page.getByRole("button", { name: "Move to another register" }).click();
  await dialog.getByRole("button", { name: /^Furniture/ }).click();
  await dialog.getByRole("radio", { name: /^Only this one/ }).check();
  const kind = dialog.getByLabel(/^What kind of asset in Furniture/);
  await expect(dialog.getByRole("button", { name: /^Move to Furniture/ })).toBeDisabled();
  await kind.selectOption({ index: 1 });
  // Long register names stay inside the window.
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await shot(page, "only-this-one");
  await dialog.getByRole("button", { name: /^Move to Furniture/ }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "ICT" })).toBeVisible({ timeout: 15_000 });
});

test("toner goes under ICT, and someone given ICT reaches the toner only", async ({ page, browser }) => {
  await signIn(page, ADMIN);
  await page.goto("/assets/inventory/settings");
  const formOf = (name: string) => page.locator("form").filter({ has: page.locator(`input[name="name"][value="${name}"]`) });
  const toner = formOf("Toner");
  await toner.getByLabel("Looked after by").selectOption({ label: "ICT" });
  await toner.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Category saved.").first()).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(toner.getByLabel("Looked after by").locator("option:checked")).toHaveText("ICT");
  const add = page.locator("form").filter({ has: page.locator('input[name="name"]') }).filter({ has: page.getByRole("button", { name: /^Add/ }) }).last();
  await add.locator('input[name="name"]').fill(SOAP);
  await add.getByLabel("Looked after by").selectOption({ label: "Facilities" });
  await add.getByRole("button", { name: /Add/ }).click();
  await expect(formOf(SOAP)).toBeVisible({ timeout: 15_000 });
  await shot(page, "looked-after-by");
  tonerUrl = await addItem(page, `E2E register toner ${STAMP}`, "Toner");
  soapUrl = await addItem(page, `E2E hand ${SOAP}`, SOAP);

  const panel = await openIct(page);
  const people = panel.getByLabel("Add a person", { exact: true });
  const label = (await people.locator("option").allTextContents()).find((text) => text.startsWith(`${EMPLOYEE_NAME} · `));
  expect(label, `${EMPLOYEE_NAME} is offered`).toBeTruthy();
  await people.selectOption({ label: label! });
  await panel.getByTestId("register-access-line").filter({ hasText: EMPLOYEE_NAME }).first().getByRole("button", { name: "Manage", exact: true }).click();
  await saveAccess(page);

  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const emp = await context.newPage();
  await signIn(emp, EMPLOYEE);
  await emp.goto("/assets/inventory");
  await expect(emp.getByText(`E2E register toner ${STAMP}`).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  await expect(emp.getByText(SOAP)).toHaveCount(0);
  await shot(emp, "ict-stock");
  await emp.goto(soapUrl);
  await missing(emp);
  for (const closed of ["/assets/inventory/items/new", "/assets/inventory/settings"]) {
    await emp.goto(closed);
    await missing(emp);
  }

  // Receive three from the quick page; the soap is not offered.
  await emp.goto("/assets/inventory/quick?mode=receive");
  const quick = emp.getByTestId("quick-stock");
  const search = quick.locator("#quick-search");
  await expect(quick.getByRole("tab", { name: "Receive in" })).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
  await search.fill(SOAP);
  await expect(quick.getByTestId("quick-item")).toHaveCount(0);
  await search.fill(`E2E register toner ${STAMP}`);
  await expect(quick.getByTestId("quick-item").first()).toBeVisible();
  await search.press("Enter");
  const ticket = quick.getByTestId("quick-ticket");
  await ticket.getByLabel(`Quantity of E2E register toner ${STAMP}`).fill("3");
  await ticket.getByTestId("quick-post").click();
  await expect(emp.getByText(/^Received: /).first()).toBeVisible({ timeout: 30_000 });

  // The rest of the stock job, on their own stock: when to reorder, moving and correcting.
  await emp.goto(tonerUrl);
  // Move is offered once there is a second store room (staging has one); the side panel's test covers it.
  await expect(emp.getByRole("button", { name: "Count", exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(emp.getByRole("button", { name: "Edit", exact: true }).filter({ visible: true })).toHaveCount(0);
  await emp.getByText("Set this item's levels").click();
  await emp.locator('input[name="reorderAt"]').filter({ visible: true }).first().fill("2");
  await shot(emp, "manager-item");
  await emp.getByRole("button", { name: /^Save/ }).filter({ visible: true }).first().click();
  await expect(emp.getByText("Stock levels saved.").first()).toBeVisible({ timeout: 15_000 });
  await emp.getByRole("button", { name: "Correct", exact: true }).filter({ visible: true }).first().click();
  await expect(emp.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 15_000 });
  await expect(emp.getByText("Page not found")).toHaveCount(0);
  await emp.goto("/assets/inventory/transfer");
  await expect(emp.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 15_000 });
  await expect(emp.getByText("Page not found")).toHaveCount(0);

  await emp.goto("/assets/inventory/movements");
  await expect(emp.getByText(`E2E register toner ${STAMP}`).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await emp.goto("/assets/inventory/stocktakes");
  await expect(emp.getByText("Page not found")).toHaveCount(0);
  await expect(emp.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await shot(emp, "ict-counts");
  await context.close();
});

test("View only sees the toner without changes; taken off sees nothing", async ({ page, browser }) => {
  await signIn(page, ADMIN);
  const lineOf = (panel: Awaited<ReturnType<typeof openIct>>) => panel.getByTestId("register-access-line").filter({ hasText: EMPLOYEE_NAME }).first();
  await lineOf(await openIct(page)).getByRole("button", { name: "View only", exact: true }).click();
  await saveAccess(page);

  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
  const emp = await context.newPage();
  await signIn(emp, EMPLOYEE);
  await emp.goto(tonerUrl);
  await expect(emp.getByText(`E2E register toner ${STAMP}`).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(emp.getByRole("button", { name: /^(Issue|Receive)( stock)?$/ }).filter({ visible: true })).toHaveCount(0);
  await expect(emp.getByText(/average cost|cost each/i).filter({ visible: true })).toHaveCount(0);
  expect(await emp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await shot(emp, "view-only-phone");
  await emp.goto("/assets/inventory/receive");
  await missing(emp);

  await lineOf(await openIct(page)).getByRole("button", { name: /^Remove / }).click();
  await saveAccess(page);
  await emp.goto("/assets/inventory");
  await missing(emp);
  await context.close();
});
