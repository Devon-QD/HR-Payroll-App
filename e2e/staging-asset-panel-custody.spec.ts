import { expect, test } from "playwright/test";

/**
 * The register's side panel on STAGING: Return or move moves an assigned
 * asset to someone else, then returns it to stock, and each time the person
 * lands back on the register with the same asset open (not on its record).
 * Changes one staging asset's custody.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

test("Return or move: move to someone else, then return to stock, staying on the register", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/assets?status=ASSIGNED");
  const firstRow = page.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true }).first();
  await firstRow.click();
  await expect(page).toHaveURL(/asset=/);
  const assetId = new URL(page.url()).searchParams.get("asset");
  expect(assetId, "asset open in the panel").toBeTruthy();
  const panel = page.getByTestId("asset-preview").filter({ visible: true }).first();
  const custody = panel.getByTestId("asset-preview-custody");
  // The name only: the photo or initials before it are not part of it.
  const holderBefore = (await custody.getByTestId("asset-preview-holder-name").textContent())?.trim() ?? "";

  // Move to someone else.
  await panel.getByTestId("asset-preview-return-or-move").click();
  await page.getByRole("menuitem", { name: "Move to someone else" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Transfer asset" })).toBeVisible();
  const select = dialog.getByTestId("asset-assignee-select");
  await expect(select.locator("option[value]:not([value=''])").first()).toBeAttached({ timeout: 15_000 });
  const target = await select.evaluate((element, holder) => {
    const options = Array.from((element as HTMLSelectElement).options).filter(
      (option) => option.value && !option.textContent?.includes(holder) && !option.textContent?.includes("Board"),
    );
    return options[0] ? { value: options[0].value, label: options[0].textContent ?? "" } : null;
  }, holderBefore);
  expect(target, "another employee to move to").not.toBeNull();
  await select.selectOption(target!.value);
  await dialog.getByRole("button", { name: "Transfer asset" }).click();

  await expect(page).toHaveURL(new RegExp(`/assets\\?(.*&)?asset=${assetId}`), { timeout: 20_000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const holderAfter = (await custody.getByTestId("asset-preview-holder-name").textContent())?.trim() ?? "";
  expect(holderAfter).not.toBe(holderBefore);
  expect(target!.label).toContain(holderAfter.split(" ")[0]);

  // Return to stock.
  await panel.getByTestId("asset-preview-return-or-move").click();
  await page.getByRole("menuitem", { name: "Return to stock" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Return asset" })).toBeVisible();
  // Where it goes and what was said about it are kept (v0.300.0).
  const place = page.getByRole("dialog").getByTestId("asset-return-place");
  const placeOption = place.locator("option").nth(1);
  const placeName = (await placeOption.textContent())!.trim();
  await place.selectOption((await placeOption.getAttribute("value"))!);
  const said = `E2E back ${Date.now().toString(36)}`;
  await page.getByRole("dialog").getByLabel("Note on its return").fill(said);
  await page.getByRole("dialog").getByRole("button", { name: "Mark returned" }).click();

  await expect(page).toHaveURL(new RegExp(`/assets\\?(.*&)?asset=${assetId}`), { timeout: 20_000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(custody).toContainText("In stock");
  await expect(panel.getByRole("button", { name: "Assign" })).toBeVisible();

  await page.goto(`/assets/${assetId}`);
  await page.getByRole("button", { name: /^History \(/ }).click();
  const timeline = page.getByTestId("asset-timeline");
  await expect(timeline).toContainText(`Taken back · ${said}`);
  await expect(timeline.getByText(/Back · .* by /).first()).toBeVisible();
  await page.goto(`/assets/${assetId}`);
  await expect(page.getByTestId("asset-stat-location").filter({ visible: true }).first()).toContainText(placeName.split(" › ").pop()!);
});
