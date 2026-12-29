import { expect, test, type Page } from "playwright/test";

const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

/**
 * Inventory on STAGING: starter categories and units, a place that holds
 * stock, a new item with levels and opening stock, the stock register with
 * its inspection panel, an edit, a pack size and archiving. Adds one item
 * (archived at the end) and one opening-stock movement to staging.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(240_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("set up inventory, add an item with opening stock, find it, edit and archive it", async ({ page }) => {
  await signIn(page);
  const name = `E2E toner ${Date.now().toString(36)}`;

  // Supplies are part of All items; the old address opens them.
  await page.goto("/assets");
  await page.locator("#ec-context-dock").getByRole("link", { name: /^All items/ }).click();
  await page.goto("/assets/inventory");
  await expect(page).toHaveURL(/\/assets\?part=supplies$/);

  // Categories and units: one click adds the usual ones.
  await page.goto("/assets/inventory/settings");
  const starter = page.getByRole("button", { name: "Add the usual categories and units" });
  if (await starter.count()) {
    await starter.first().click();
    await expect(page.getByLabel("Name").first()).toHaveValue(/.+/, { timeout: 20_000 });
  }
  await page.goto("/assets/inventory/settings/units");
  await expect(page.locator('input[name="code"][value="EA"]')).toHaveCount(1);

  // A place that holds stock: keep any there is (the store carried from v0.186.0), else add one.
  await page.goto("/assets/inventory/settings/stock-locations");
  if ((await page.getByText("Default", { exact: true }).count()) === 0) {
    await page.locator("#stock-location-add").selectOption({ index: 1 });
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("Default", { exact: true })).toBeVisible({ timeout: 20_000 });
  }

  // A new toner with levels and 5 on the shelf.
  await page.goto("/assets/inventory/items/new");
  await page.locator("#item-name").fill(name);
  // Production's own categories come with each staging copy: prefer one for toner, else the first.
  const toner = page.locator("#item-category option", { hasText: "Toner" });
  if (await toner.count()) await page.locator("#item-category").selectOption((await toner.first().getAttribute("value"))!);
  else await page.locator("#item-category").selectOption({ index: 1 });
  await page.locator("#item-brand").fill("HP");
  await page.locator("#item-model").fill("CF258A");
  await page.getByLabel("Reorder at").fill("3");
  await page.getByLabel("Maximum").fill("10");
  await page.locator("#open-qty").fill("5");
  await page.locator("#open-cost").fill("685");
  await page.getByRole("button", { name: "Add item" }).click();
  await page.waitForURL(/\/assets\/inventory\/items\/(?!new)[^/?]+$/, { timeout: 30_000 });
  const itemUrl = page.url();
  await expect(page.getByRole("heading", { name }).first()).toBeVisible();
  await expect(page.getByText("5 each available")).toBeVisible();
  await expect(page.getByText("Opening stock").first()).toBeVisible();

  // The register finds it; selecting the row opens the inspection panel beside the list.
  await page.goto(`/assets/inventory?q=${encodeURIComponent(name)}`);
  await page.getByRole("link", { name: new RegExp(`^Open ${name} `) }).first().click();
  const panel = page.getByTestId("inventory-inspection");
  await expect(panel).toBeVisible();
  await expect(panel.getByText("each available")).toBeVisible();
  await expect(panel.getByRole("meter", { name: /^5 available/ })).toBeVisible();

  // Edit the brand.
  await page.goto(`${itemUrl}/edit`);
  await page.locator("#item-brand").fill("HP Inc");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(itemUrl, { timeout: 30_000 });
  await expect(page.getByText("HP Inc").first()).toBeVisible();

  // A box of 12.
  await page.locator(`select[name="unitId"]`).selectOption({ label: "Box" });
  await page.locator(`input[name="factor"]`).fill("12");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("1 box = 12 each")).toBeVisible({ timeout: 20_000 });

  // Archive it (it has movements, so it can't be deleted); it moves to Archived items.
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible({ timeout: 20_000 });
  await page.goto(`/assets/inventory?archived=1&q=${encodeURIComponent(name)}`);
  await expect(page.getByRole("link", { name: new RegExp(`^Open ${name} `) }).first()).toBeVisible();
});

test("receive, issue, refuse an over-issue, take back, move, print and download", async ({ page }) => {
  await signIn(page);
  const name = `E2E paper ${Date.now().toString(36)}`;

  // An item with no stock yet (setup is left by the first test, or already there).
  await page.goto("/assets/inventory/items/new");
  await page.locator("#item-name").fill(name);
  await page.locator("#item-category").selectOption({ index: 1 });
  await page.getByLabel("Reorder at").fill("3");
  await page.getByRole("button", { name: "Add item" }).click();
  await page.waitForURL(/\/assets\/inventory\/items\/(?!new)[^/?]+$/, { timeout: 30_000 });
  const itemUrl = page.url();
  const itemId = itemUrl.split("/").pop()!;

  // Receive 10 at 100 each, with a delivery note number.
  await page.getByRole("button", { name: "Receive", exact: true }).first().click();
  await page.waitForURL(/\/assets\/inventory\/receive\?item=/);
  const receive = page.getByTestId("movement-form-receive");
  await receive.getByLabel(`Quantity of ${name}`).fill("10");
  const cost = receive.locator("#mv-cost-0");
  if (await cost.count()) await cost.fill("100");
  await receive.locator("#mv-reference").fill("DN-E2E-1");
  await receive.getByRole("button", { name: "Receive 1 item" }).click();
  await page.waitForURL(/\/assets\/inventory\/movements\/[^/?]+$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /^GRN-\d{4}-\d+$/ })).toBeVisible();
  await expect(page.getByText("DN-E2E-1")).toBeVisible();

  // Its goods received note prints with lines to sign.
  await page.getByRole("button", { name: /Print or save goods received note/ }).click();
  const note = page.getByTestId("inventory-print-document");
  await expect(note.getByRole("heading", { name: "Goods received note" })).toBeVisible();
  await expect(note.getByText(name)).toBeVisible();
  await expect(note.getByText(/Checked by: name, signature and date/)).toBeVisible();

  // Issue 8 to a person: it warns that stock drops to the reorder level.
  await page.goto(`/assets/inventory/issue?item=${itemId}`);
  const issue = page.getByTestId("movement-form-issue");
  await issue.locator("#mv-recipient").selectOption({ index: 1 });
  await issue.getByLabel(`Quantity of ${name}`).fill("8");
  await expect(issue.getByText("Afterwards 2 each in stock")).toBeVisible();
  await issue.locator("#mv-reason").fill("E2E issue");
  await issue.getByRole("button", { name: "Issue 1 item" }).click();
  await page.waitForURL(/\/assets\/inventory\/movements\/[^/?]+$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /^ISS-\d{4}-\d+$/ })).toBeVisible();

  // Asking for more than is there is stopped before posting.
  await page.goto(`/assets/inventory/issue?item=${itemId}`);
  const over = page.getByTestId("movement-form-issue");
  await over.getByLabel(`Quantity of ${name}`).fill("5");
  await expect(over.getByText("Only 2 each here.")).toBeVisible();
  await expect(over.getByRole("button", { name: "Issue 1 item" })).toBeDisabled();

  // One comes back unused.
  await page.goto(`/assets/inventory/return?item=${itemId}`);
  const back = page.getByTestId("movement-form-return");
  await back.getByLabel(`Quantity of ${name}`).fill("1");
  await back.locator("#mv-reason").fill("Not needed");
  await back.getByRole("button", { name: "Take back 1 item" }).click();
  await page.waitForURL(/\/assets\/inventory\/movements\/[^/?]+$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /^RTN-\d{4}-\d+$/ })).toBeVisible();

  // Move one, when there is a second place that holds stock.
  await page.goto(`/assets/inventory/transfer?item=${itemId}`);
  const move = page.getByTestId("movement-form-transfer");
  if ((await move.locator("#mv-to option").count()) > 1) {
    await move.locator("#mv-to").selectOption({ index: 1 });
    await move.getByLabel(`Quantity of ${name}`).fill("1");
    await move.getByRole("button", { name: "Move 1 item" }).click();
    await page.waitForURL(/\/assets\/inventory\/movements\/[^/?]+$/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: /^TRF-\d{4}-\d+$/ })).toBeVisible();
  }

  // 10 − 8 + 1 = 3 in all, wherever it is.
  await page.goto(itemUrl);
  await expect(page.getByText("3 each available")).toBeVisible();

  // The Movements tab lists them, and they download to Excel.
  await page.goto(`/assets/inventory/movements?q=${encodeURIComponent(name)}`);
  await expect(page.getByRole("link", { name: /^Open GRN-/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^Open ISS-/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^Open RTN-/ }).first()).toBeVisible();
  const excel = await page.request.get(`/assets/inventory/movements/export?q=${encodeURIComponent(name)}&format=xlsx`);
  expect(excel.status()).toBe(200);
  expect(excel.headers()["content-type"]).toContain("spreadsheetml");

  // Tidy up: archive it.
  await page.goto(itemUrl);
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible({ timeout: 20_000 });
});

test("correct, record damage, reverse it, count and approve a stocktake, merge a duplicate", async ({ page }) => {
  await signIn(page);
  const stamp = Date.now().toString(36);
  const name = `E2E ink ${stamp}`;
  const dupName = `E2E ink dup ${stamp}`;

  async function newItemWithStock(itemName: string, qty: string) {
    await page.goto("/assets/inventory/items/new");
    await page.locator("#item-name").fill(itemName);
    await page.locator("#item-category").selectOption({ index: 1 });
    await page.getByRole("button", { name: "Add item" }).click();
    await page.waitForURL(/\/assets\/inventory\/items\/(?!new)[^/?]+$/, { timeout: 30_000 });
    const url = page.url();
    const id = url.split("/").pop()!;
    await page.goto(`/assets/inventory/receive?item=${id}`);
    const receive = page.getByTestId("movement-form-receive");
    await receive.getByLabel(`Quantity of ${itemName}`).fill(qty);
    const cost = receive.locator("#mv-cost-0");
    if (await cost.count()) await cost.fill("50");
    await receive.getByRole("button", { name: "Receive 1 item" }).click();
    await page.waitForURL(/\/assets\/inventory\/movements\/[^/?]+$/, { timeout: 30_000 });
    return { url, id };
  }

  const item = await newItemWithStock(name, "10");

  // A count difference: one fewer than recorded.
  await page.goto(`/assets/inventory/correct?kind=adjust&item=${item.id}`);
  const correct = page.getByTestId("movement-form-adjust");
  await correct.locator("#mv-direction").selectOption("remove");
  await correct.getByLabel(`Quantity of ${name}`).fill("1");
  await correct.locator("#mv-reason").fill("Counted 9 on the shelf");
  await correct.getByRole("button", { name: "Correct 1 item" }).click();
  await page.waitForURL(/\/assets\/inventory\/movements\/[^/?]+$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /^ADJ-\d{4}-\d+$/ })).toBeVisible();

  // Damaged stock, recorded by mistake and reversed.
  await page.goto(`/assets/inventory/correct?kind=damaged&item=${item.id}`);
  const damaged = page.getByTestId("movement-form-damaged");
  await damaged.getByLabel(`Quantity of ${name}`).fill("1");
  await damaged.locator("#mv-reason").fill("Cartridge leaked");
  await damaged.getByRole("button", { name: "Record 1 item" }).click();
  await page.waitForURL(/\/assets\/inventory\/movements\/[^/?]+$/, { timeout: 30_000 });
  const damagedNumber = (await page.getByRole("heading", { name: /^DMG-\d{4}-\d+$/ }).textContent())!.trim();
  const damagedUrl = page.url();
  await page.getByRole("button", { name: "Reverse", exact: true }).click();
  await page.locator("#reverse-reason").fill("Wrong cartridge");
  await page.getByTestId("reverse-movement").getByRole("button", { name: "Reverse", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reverse", exact: true }).click();
  await page.waitForURL((url) => url.href !== damagedUrl && /\/assets\/inventory\/movements\/[^/?]+$/.test(url.pathname), { timeout: 30_000 });
  await expect(page.getByRole("link", { name: damagedNumber, exact: true })).toBeVisible();
  await page.goto(damagedUrl);
  await expect(page.getByText(/^Reversed by REV-\d{4}-\d+$/).first()).toBeVisible();
  await page.goto(item.url);
  await expect(page.getByText("9 each available")).toBeVisible();

  // A stocktake of every place: everything as expected except this item, one short.
  // First cancel any count an earlier run left open (one open count per place).
  await page.goto("/assets/inventory/stocktakes");
  for (let guard = 0; guard < 5; guard += 1) {
    const open = page.getByRole("row").filter({ hasText: /Counting|Waiting for approval/ }).getByRole("link", { name: /^Open CNT-/ });
    if (!(await open.count())) break;
    await page.goto((await open.first().getAttribute("href"))!);
    await page.getByRole("button", { name: "Cancel the count" }).click();
    await page.getByLabel("Why it is being cancelled").fill("Left open by an earlier e2e run");
    await page.getByRole("button", { name: "Cancel the count" }).click();
    await expect(page.getByText("Count cancelled. Stock was not changed.")).toBeVisible({ timeout: 30_000 });
    await page.goto("/assets/inventory/stocktakes");
  }
  await page.locator("#count-title").fill(`E2E count ${stamp}`);
  await page.getByRole("button", { name: "Start the count" }).click();
  await page.waitForURL(/\/assets\/inventory\/stocktakes\/[^/?]+$/, { timeout: 30_000 });
  const countUrl = page.url();
  const sheet = page.getByTestId("count-sheet");
  const rows = sheet.getByTestId("count-line");
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });
  const total = await rows.count();
  expect(total).toBeGreaterThan(0);
  for (let i = 0; i < total; i += 1) {
    const row = rows.nth(i);
    const expected = Number.parseFloat(((await row.locator("td").nth(2).textContent()) ?? "0").replace(/,/g, "")) || 0;
    const mine = ((await row.locator("td").first().textContent()) ?? "").includes(name);
    await row.locator("input").first().fill(String(mine ? expected - 1 : expected));
    if (mine) await row.locator("select").selectOption("LOST");
  }
  await sheet.getByRole("button", { name: "Save and send for approval" }).click();
  await expect(page.getByText("Ready for approval")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByText("Stock was set to the count by")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: /^STK-\d{4}-\d+$/ })).toBeVisible();
  const sheetPdf = await page.request.get(`${countUrl}/print`);
  expect(sheetPdf.status()).toBe(200);
  const countExcel = await page.request.get(`${countUrl}/export?format=xlsx`);
  expect(countExcel.headers()["content-type"]).toContain("spreadsheetml");
  await page.goto(item.url);
  await expect(page.getByText("8 each available")).toBeVisible();

  // A duplicate with 2 in stock merges into it: 8 + 2 = 10.
  const dup = await newItemWithStock(dupName, "2");
  await page.goto(dup.url);
  const merge = page.getByTestId("merge-item");
  const keepValue = await merge.locator("#merge-target option", { hasText: `${name} (` }).first().getAttribute("value");
  await merge.locator("#merge-target").selectOption(keepValue!);
  await merge.getByRole("button", { name: "Merge into it" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Merge", exact: true }).click();
  await page.waitForURL(item.url, { timeout: 30_000 });
  await expect(page.getByText("10 each available")).toBeVisible();
  await page.goto(dup.url);
  await expect(page.getByText(`Merged into ${name}`)).toBeVisible();

  // Tidy up: archive it.
  await page.goto(item.url);
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible({ timeout: 20_000 });
});

test("toner fits a printer: it shows on the printer's page and issues to it", async ({ page }) => {
  await signIn(page);
  const name = `E2E HP 230A toner ${Date.now().toString(36)}`;
  await page.goto("/assets/inventory/items/new");
  await page.locator("#item-name").fill(name);
  await page.locator("#item-category").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Add item" }).click();
  await page.waitForURL(/\/assets\/inventory\/items\/(?!new)[^/?]+$/, { timeout: 30_000 });
  const itemUrl = page.url();
  const itemId = itemUrl.split("/").pop()!;
  await page.goto(`/assets/inventory/receive?item=${itemId}`);
  const receive = page.getByTestId("movement-form-receive");
  await receive.getByLabel(`Quantity of ${name}`).fill("3");
  await receive.getByRole("button", { name: "Receive 1 item" }).click();
  await page.waitForURL(/\/assets\/inventory\/movements\/[^/?]+$/, { timeout: 30_000 });

  // It fits one printer (an HP LaserJet when staging has one).
  await page.goto(itemUrl);
  await page.getByRole("button", { name: "Add a machine" }).click();
  const select = page.locator(`#fit-asset-${itemId}`);
  const printer = select.locator("option", { hasText: "HP LaserJet" });
  const assetId = (await printer.count()) ? await printer.first().getAttribute("value") : await select.locator("option").nth(1).getAttribute("value");
  await select.selectOption(assetId!);
  await select.locator("xpath=ancestor::form").getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Added.").first()).toBeVisible({ timeout: 20_000 });

  // The printer's page lists it, and Issue to this asset fills in the printer.
  await page.goto(`/assets/${assetId}`);
  await expect(page.getByText("Consumables").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name }).first()).toBeVisible();
  // Its own row (earlier runs may have left other toner fitting the same printer).
  await page.locator("li", { has: page.getByRole("link", { name }) }).getByRole("link", { name: "Issue to this asset" }).click();
  await page.waitForURL(/\/assets\/inventory\/issue\?item=.+&asset=/, { timeout: 30_000 });
  const issue = page.getByTestId("movement-form-issue");
  await expect(issue.locator("#mv-recipient-type")).toHaveValue("ASSET");
  await expect(issue.locator("#mv-recipient")).toHaveValue(assetId!);
  // Type and brand follow the machine; the machine's list is only that type and brand.
  await expect(issue.locator("#mv-equip-type")).not.toHaveValue("");
  const matching = await issue.locator("#mv-recipient option").count();
  await issue.locator("#mv-equip-type").selectOption("");
  await issue.locator("#mv-brand").selectOption("");
  expect(await issue.locator("#mv-recipient option").count()).toBeGreaterThanOrEqual(matching);
  await expect(issue.locator("#mv-recipient")).toHaveValue(assetId!);
  // Only what fits the machine is offered; Show all stock opens the rest.
  const fits = issue.getByTestId("fits-chosen-asset");
  await expect(fits.getByRole("button", { name: new RegExp(`\\+ ${name}`) })).toBeVisible();
  await expect(issue.locator("#mv-search")).toHaveAttribute("placeholder", /what fits this machine/);
  await fits.getByLabel(/Show all stock/).check();
  await expect(issue.locator("#mv-search")).toHaveAttribute("placeholder", /Scan a barcode/);
  await fits.getByLabel(/Show all stock/).uncheck();
  // The department is its own field, recorded with the machine.
  const department = issue.locator("#mv-department");
  await department.selectOption({ index: 1 });
  const departmentName = (await department.locator("option:checked").textContent())!.trim();
  await issue.getByLabel(`Quantity of ${name}`).fill("1");
  await issue.getByRole("button", { name: "Issue 1 item" }).click();
  await page.waitForURL(/\/assets\/inventory\/movements\/[^/?]+$/, { timeout: 30_000 });
  await expect(page.getByText("Equipment type").first()).toBeVisible();
  await expect(page.getByText(departmentName).first()).toBeVisible();

  // Stock consumption counts it by machine and by department.
  await page.goto("/reports/assets/consumption?period=all&by=department");
  await expect(page.getByRole("cell", { name: departmentName }).first()).toBeVisible({ timeout: 30_000 });
  await page.goto("/reports/assets/consumption?period=all&by=type");
  await expect(page.getByRole("button", { name: "By equipment type" }).or(page.getByRole("link", { name: "By equipment type" })).first()).toBeVisible();
  // The detail: month by month, colour, department, machine and each item's pace (v0.238.0).
  const detail = page.getByTestId("consumption-detail");
  await expect(detail.getByTestId("consumption-monthly")).toBeVisible();
  await expect(detail.getByTestId("consumption-by-colour")).toBeVisible();
  await expect(detail.getByTestId("consumption-by-department")).toContainText(departmentName);
  await expect(detail.getByTestId("consumption-by-machine")).toBeVisible();
  await expect(detail.getByRole("link", { name }).first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/stock-consumption-detail.png`, fullPage: true });

  // The printer's Purchase tab counts what its consumables cost (the admin sees stock costs).
  await page.goto(`/assets/${assetId}`);
  await page.getByTestId("asset-detail-tabs").getByRole("button", { name: /^Purchase/ }).click();
  const cost = page.getByTestId("asset-ownership-cost");
  await expect(cost).toBeVisible({ timeout: 30_000 });
  await expect(cost).toContainText("Supplies");
  await expect(cost).toContainText(/issues? since/);

  // The Consumables card, on the Overview tab, links to every issue to it: the movements list narrowed to this machine.
  await page.getByTestId("asset-detail-tabs").getByRole("button", { name: /^Overview/ }).click();
  await page.getByRole("link", { name: "See every issue to it" }).click();
  await expect(page.getByTestId("movements-for-asset")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: /^Open ISS-/ }).first()).toBeVisible();

  // Taking it back records the same machine and department.
  await page.goto(`/assets/inventory/return?item=${itemId}`);
  const back = page.getByTestId("movement-form-return");
  await back.locator("#mv-recipient-type").selectOption("ASSET");
  await back.locator("#mv-recipient").selectOption(assetId!);
  await back.locator("#mv-department").selectOption({ label: departmentName });
  await back.locator("#mv-reason").fill("E2E not needed");
  await back.getByRole("button", { name: "Take back 1 item" }).click();
  await page.waitForURL(/\/assets\/inventory\/movements\/[^/?]+$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: /^RTN-\d{4}-\d+$/ })).toBeVisible();
  await expect(page.getByText(departmentName).first()).toBeVisible();

  // Tidy up: archive it (an archived item leaves the printer's card).
  await page.goto(itemUrl);
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible({ timeout: 20_000 });
});
