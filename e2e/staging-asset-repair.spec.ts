import { expect, test } from "playwright/test";

/**
 * Repair on STAGING (v0.301.0): send an asset for repair with a past due
 * date, see it on the Overview as overdue, then record it back. Leaves one
 * repair and one maintenance record on a staging asset.
 */
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
test.setTimeout(120_000);

test("send for repair, see it overdue on the Overview, and record it back", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/assets?status=ASSIGNED");
  await page.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/asset=/);
  const id = new URL(page.url()).searchParams.get("asset")!;
  await page.goto(`/assets/${id}`);
  await page.getByRole("button", { name: "Asset actions" }).click();
  await page.getByRole("menuitem", { name: "Send for repair" }).click();
  const fault = `E2E screen ${Date.now().toString(36)}`;
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: /^Send .* for repair$/ })).toBeVisible();
  await dialog.getByLabel("What is wrong?").fill(fault);
  await dialog.getByLabel("Who is repairing it? (optional)").fill("E2E Repairs Ltd");
  const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
  await dialog.getByLabel("Sent on").fill(day(10));
  await dialog.getByLabel("Due back (optional)").fill(day(3));
  await dialog.getByRole("button", { name: "Send for repair" }).click();

  const strip = page.getByTestId("asset-repair");
  await expect(strip).toContainText("At E2E Repairs Ltd since", { timeout: 20_000 });
  await expect(strip).toContainText("overdue");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asset-repair.png` });

  await page.goto("/assets/attention");
  await expect(page.getByTestId("attention-list")).toContainText(fault);

  await page.goto(`/assets/${id}`);
  await page.getByTestId("asset-repair").getByRole("button", { name: "Back from repair" }).click();
  await dialog.getByLabel("What was done? (optional)").fill(`Replaced it, ${fault}`);
  await dialog.getByLabel("Cost (optional)").fill("125.50");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("asset-repair")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId("asset-maintenance")).toContainText(`Replaced it, ${fault}`);
  // The one history tells both, and Repairs shows only those (v0.302.0).
  await page.goto(`/assets/${id}?section=history`);
  const history = page.getByTestId("resource-history");
  await expect(history).toContainText("Sent for repair to E2E Repairs Ltd");
  await history.getByRole("button", { name: "Repairs and service" }).click();
  await expect(history.getByTestId("history-event").first()).toHaveAttribute("data-group", "repairs");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/asset-history.png` });
  await page.goto("/assets/attention");
  await expect(page.getByRole("heading", { level: 1, name: "Needs attention" })).toBeVisible();
  await expect(page.getByText(fault)).toHaveCount(0);
});
