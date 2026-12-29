import { expect, test } from "playwright/test";

/**
 * The Assets page on STAGING: count filters, the core columns plus the
 * Columns menu, an asset opening in the docked side panel (the list stays
 * uncovered), bulk selection with printed labels, and a permanent delete.
 * The delete removes one staging asset, so this spec runs last.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

test("tabs and counts, then an asset opens over the list and closes", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/assets");
  // At desktop widths the Resources context panel replaces the section tabs.
  const tabs = page.locator("#ec-context-dock");
  for (const label of ["Overview", "All items", "Locations", "Departments", "Verification", "Asset setup"]) {
    // All items also says how many there are.
    await expect(tabs.getByRole("link", { name: new RegExp(`^${label}( \\d+)?$`) })).toBeVisible();
  }
  const counts = page.getByTestId("asset-count-filters").filter({ visible: true }).first();
  for (const label of ["Equipment", "With someone", "Ready", "In repair"]) {
    await expect(counts.getByRole("link", { name: new RegExp(`^${label} \\d+$`) })).toBeVisible();
  }
  await page.goto("/assets?part=equipment");
  // Core columns; holder and location share "Held by"; the last count shares a column with the
  // register (once registers are set up) or the warranty.
  const header = (name: string | RegExp) => page.getByRole("columnheader", { name, exact: true }).filter({ visible: true });
  for (const name of ["Asset", "Held by", "Status", /^(Register|Warranty) \/ count$/]) {
    await expect(header(name).first()).toBeVisible();
  }
  await expect(header("Holder")).toHaveCount(0);
  // The Columns menu adds one and the browser remembers it.
  await page.getByTestId("asset-register-columns").filter({ visible: true }).first().click();
  await page.getByRole("menuitemcheckbox", { name: "Department" }).click();
  await page.keyboard.press("Escape");
  await expect(header("Department").first()).toBeVisible();
  await page.reload();
  await expect(header("Department").first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/assets-register.png` });
  // A count filters the list and shows as selected.
  await counts.getByRole("link", { name: /^With someone \d+$/ }).click();
  await expect(page).toHaveURL(/status=ASSIGNED/);
  await expect(
    page.getByTestId("asset-count-filters").filter({ visible: true }).first().getByRole("link", { name: /^With someone \d+$/ }),
  ).toHaveAttribute("aria-current", "page");

  const firstRow = page.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true }).first();
  await expect(firstRow).toBeVisible();
  await firstRow.click();
  await expect(page).toHaveURL(/\/assets\?(.*&)?asset=/);
  const panel = page.getByTestId("asset-preview").filter({ visible: true }).first();
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Open record")).toBeVisible();
  // Cards: custody and details always; a count is either shown or flagged as pending.
  await expect(panel.getByTestId("asset-preview-custody")).toContainText("Holder");
  await expect(panel.getByTestId("asset-preview-details")).toContainText("Serial");
  await expect(panel).toContainText(/Last verified|Verification pending/);
  await expect(panel.getByRole("button", { name: "QR label" })).toBeVisible();
  // The admin can change custody from the panel; the menu offers move and return.
  const custody = panel.getByTestId("asset-preview-return-or-move");
  if (await custody.count()) {
    await custody.click();
    await expect(page.getByRole("menuitem", { name: "Move to someone else" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Return to stock" })).toBeVisible();
    await page.keyboard.press("Escape");
  }
  // Docked, not floating: the panel starts right of the table, which narrows to its core columns.
  const list = page.getByTestId("asset-register-main");
  const [listBox, panelBox] = await Promise.all([list.boundingBox(), panel.boundingBox()]);
  expect(listBox, "register list").not.toBeNull();
  expect(panelBox, "preview panel").not.toBeNull();
  expect(listBox!.x + listBox!.width).toBeLessThanOrEqual(panelBox!.x + 1);
  await expect(header("Department")).toHaveCount(0);
  // The four core columns stay while docked, all inside the list (no sideways scroll needed).
  for (const name of ["Asset", "Held by", "Status", /^(Register|Warranty) \/ count$/]) {
    const box = await header(name).first().boundingBox();
    expect(box, `${name} column`).not.toBeNull();
    expect(box!.x + box!.width, `${name} column fits beside the panel`).toBeLessThanOrEqual(panelBox!.x + 1);
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/assets-page-preview.png` });

  await panel.getByLabel("Close preview").click();
  await expect(page).not.toHaveURL(/asset=/);
  await expect(page.getByTestId("asset-preview")).toHaveCount(0);
});


test("bulk selection prints labels, and an admin deletes an asset permanently", async ({ page, context }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/assets");
  const boxes = page.getByRole("checkbox", { name: /^Select (?!all rows)/ }).filter({ visible: true });
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  const bar = page.getByRole("status").filter({ hasText: "2 selected" });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("button", { name: "Export selected" })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/assets-bulk-bar.png` });

  const [labels] = await Promise.all([
    context.waitForEvent("page"),
    bar.getByRole("button", { name: "Print labels" }).click(),
  ]);
  await labels.addInitScript(() => {
    window.print = () => undefined;
  });
  await labels.waitForLoadState();
  await expect(labels).toHaveURL(/\/assets\/labels\/print\?id=.+&id=/);
  await expect(labels.getByTestId("asset-label").filter({ visible: true })).toHaveCount(2);
  await labels.close();

  // Delete the last asset on the page.
  await bar.getByRole("button", { name: "Clear" }).click();
  const total = async () => Number((await page.getByRole("heading", { name: /^Items \(\d+\)$/ }).first().textContent())?.match(/\d+/)?.[0]);
  const before = await total();
  const last = boxes.last();
  const label = (await last.getAttribute("aria-label")) ?? "";
  await last.check();
  await page.getByRole("button", { name: "Delete selected" }).click();
  const dialog = page.getByTestId("asset-delete-dialog");
  await expect(dialog).toBeVisible();
  const confirm = dialog.getByRole("button", { name: "Delete asset" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Type DELETE to confirm").fill("DELETE");
  await dialog.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished)));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/assets-delete-dialog.png` });
  await confirm.click();
  await expect(page.getByText(/^Deleted /).first()).toBeVisible();
  await expect.poll(total).toBe(before - 1);
  await expect(page.getByRole("checkbox", { name: label, exact: true })).toHaveCount(0);
});
