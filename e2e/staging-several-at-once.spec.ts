import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Several at once on STAGING: a list of assets is pasted, one line is fixed,
 * a second person approves the lot, then their condition is changed together.
 * And a list of stock items is pasted and added.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_ASSET_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const MAKE = `Listmake ${RUN}`;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !APPROVER || !PASSWORD, "staging only");
test.setTimeout(240_000);

async function signIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  return page;
}
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/several-${name}.png`, fullPage: true });
};
const phone = async (page: Page, name: string) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, `${name}-phone`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name} fits a phone`).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
};
/** A paste before the page is ready does nothing, so paste until the first cell has something. */
const paste = (page: Page, label: string, rows: string[][]) =>
  expect(async () => {
    await pasteOnce(page, label, rows);
    await expect(page.getByLabel(label, { exact: true })).not.toHaveValue("", { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
const pasteOnce = (page: Page, label: string, rows: string[][]) =>
  page.getByLabel(label, { exact: true }).evaluate((box, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, rows.map((cells) => cells.join("\t")).join("\n"));
const suggestions = (page: Page, label: string) =>
  page.getByLabel(label, { exact: true }).evaluate((box) => [...((box as HTMLInputElement).list?.options ?? [])].map((o) => o.value));

test("a pasted list of assets is fixed, approved together, then changed together", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/assets/list");
  const list = page.getByTestId("asset-list");
  await expect(list).toBeVisible({ timeout: 30_000 });
  const kinds = await suggestions(page, "Kind, line 1");
  const kind = kinds.find((k) => /laptop/i.test(k)) ?? kinds[0]!;
  await paste(page, "Kind, line 1", [
    ["Category", "Brand", "Model", "Serial No", "Price", "Date bought", "Colour"],
    [kind, MAKE, "One", `S1-${RUN}`, "TT$4,500.00", "31/02/2026", "Red"],
    [kind, MAKE, "Two", `S2-${RUN}`, "1200", "03/02/2026", "Blue"],
  ]);
  await expect(page.getByText("Left out, no matching column: Colour.")).toBeVisible();
  await page.getByRole("button", { name: "Check the list" }).click();
  await expect(page.getByTestId("list-result")).toHaveText("1 ready. 1 to fix, or save the rest first.", { timeout: 20_000 });
  await expect(page.getByTestId("list-line").first()).toContainText('"31/02/2026" is not a date');
  await shot(page, "assets");
  await phone(page, "assets");
  await page.getByLabel("Date bought, line 1", { exact: true }).fill("28/02/2026");
  await page.getByRole("button", { name: "Check the list" }).click();
  await expect(page.getByTestId("list-result")).toHaveText("All 2 ready.", { timeout: 20_000 });
  await page.getByRole("button", { name: "Send 2 lines for review" }).click();
  await page.waitForURL(/\/assets\/(drafts|attention\?view=entries)/, { timeout: 30_000 });
  await expect(page.getByTestId("draft-batch").filter({ hasText: MAKE })).toContainText("Waiting for someone else to approve.");

  const second = await signIn(browser, APPROVER);
  await second.goto("/assets/attention?view=entries");
  const batch = second.getByTestId("draft-batch").filter({ hasText: MAKE });
  await expect(batch).toContainText("2 assets from a list", { timeout: 30_000 });
  await shot(second, "review");
  await batch.getByRole("button", { name: "Approve all 2" }).click();
  await expect(second.getByText("2 assets added.").first()).toBeVisible({ timeout: 30_000 });
  await expect(batch).toHaveCount(0);
  await second.context().close();

  // The same serial again is refused at the check.
  await page.goto("/assets/list");
  await paste(page, "Kind, line 1", [["Kind", "Make", "Serial number"], [kind, MAKE, `s1 ${RUN}`]]);
  await page.getByRole("button", { name: "Check the list" }).click();
  await expect(page.getByTestId("list-line").first()).toContainText("already has this serial number", { timeout: 20_000 });

  await page.goto(`/assets?query=${encodeURIComponent(MAKE)}`);
  const boxes = page.getByRole("row").filter({ hasText: MAKE }).getByRole("checkbox");
  await expect(boxes).toHaveCount(2, { timeout: 30_000 });
  for (const box of await boxes.all()) await box.check();
  await page.getByRole("button", { name: "Change details" }).click();
  const dialog = page.getByTestId("change-many-dialog");
  await dialog.getByLabel("Condition").selectOption("FAIR");
  await expect(dialog.getByTestId("change-many-summary")).toContainText("2 assets change.");
  await shot(page, "change");
  await dialog.getByRole("button", { name: "Change 2 assets" }).click();
  await expect(page.getByText("2 assets changed.").first()).toBeVisible({ timeout: 20_000 });
  await page.context().close();
});

test("a pasted list of stock items is added with what is on the shelf", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/assets/inventory/items/list");
  await expect(page.getByTestId("item-list")).toBeVisible({ timeout: 30_000 });
  const [category] = await suggestions(page, "Category, line 1");
  const [unit] = await suggestions(page, "Counted in, line 1");
  const [place] = await suggestions(page, "Where, line 1");
  await paste(page, "Item, line 1", [
    [`List pens ${RUN}`, category!, unit!, "40", "2.50", place!],
    [`List paper ${RUN}`, category!, unit!, "lots", "", place!],
  ]);
  await page.getByRole("button", { name: "Check the list" }).click();
  await expect(page.getByTestId("list-line").nth(1)).toContainText('"lots" is not a number', { timeout: 20_000 });
  await shot(page, "items");
  await page.getByRole("button", { name: "Add 1 item" }).click();
  await expect(page.getByText("1 item added.").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("list-line")).toHaveCount(1);
  await page.getByLabel("In stock now, line 1", { exact: true }).fill("12");
  await page.getByRole("button", { name: "Check the list" }).click();
  await page.getByRole("button", { name: "Add 1 item" }).click();
  await page.waitForURL(/\/assets\?part=supplies/, { timeout: 30_000 });
  await page.goto(`/assets/inventory?q=${encodeURIComponent(`List pens ${RUN}`)}`);
  await expect(page.getByRole("row").filter({ hasText: `List pens ${RUN}` })).toContainText("40", { timeout: 30_000 });
  await page.context().close();
});
