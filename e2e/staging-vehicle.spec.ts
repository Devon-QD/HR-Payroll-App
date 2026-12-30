import { expect, test, type Browser, type Page } from "playwright/test";

/** A vehicle on STAGING: its odometer, a service due by distance, and where that shows. Leaves one test vehicle. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_ASSET_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !APPROVER || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

const MODEL = `Hilux ${Date.now().toString(36)}`;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/vehicle-${name}.png` });
};

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** A new asset in Vehicles, approved by a second person. */
async function addVehicle(page: Page, browser: Browser): Promise<string> {
  await page.goto("/assets/setup?view=categories");
  const suggested = page.getByTestId("asset-setup-suggested");
  if (await suggested.count()) {
    await suggested.getByRole("button", { name: "Add suggested groups and categories" }).click();
    await expect(page.getByText(/^Added \d+ group/).first()).toBeVisible({ timeout: 15_000 });
  }
  await page.goto("/assets/new");
  const form = page.getByTestId("asset-form").filter({ visible: true });
  const category = form.locator('select[name="categoryDefinitionId"]');
  const id = await category.evaluate((el) => [...(el as HTMLSelectElement).options].find((o) => /Vehicles\s*$/.test(o.text))?.value ?? "");
  expect(id, "the Vehicles category is offered").not.toBe("");
  await category.selectOption(id);
  await form.locator('input[name="modelName"]').fill(MODEL);
  await form.getByRole("button", { name: "Submit for review" }).first().click();
  await page.waitForURL(/submitted=1/, { timeout: 30_000 });

  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const approver = await context.newPage();
  await signIn(approver, APPROVER);
  await approver.goto("/assets/attention?view=entries");
  await approver.getByTestId("draft-row").filter({ hasText: MODEL, visible: true }).first().getByRole("button", { name: "Approve and create" }).click();
  await approver.waitForURL(/\/assets\/c[a-z0-9]+/, { timeout: 30_000 });
  const made = new URL(approver.url()).pathname.split("/").pop()!;
  await context.close();
  return made;
}

test("a service comes due by distance", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, ADMIN);
  const id = await addVehicle(page, browser);

  await page.goto(`/assets?asset=${id}`);
  const panel = page.getByTestId("asset-preview").filter({ visible: true });
  const actions = panel.getByTestId("asset-actions");
  const odometer = panel.getByTestId("vehicle-odometer");
  const next = panel.getByTestId("vehicle-service");
  const dialog = page.getByRole("dialog");
  await expect(odometer).toContainText("No reading yet", { timeout: 30_000 });
  await expect(next).toContainText("Not set");

  await actions.getByRole("button", { name: "Record service" }).click();
  await dialog.getByLabel("Odometer now, in km").fill("40,000");
  await dialog.getByLabel("Next service after").selectOption("5000");
  await dialog.getByLabel("Cost (optional)").fill("950");
  await shot(page, "service");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  await expect(odometer).toContainText("40,000 km");
  await expect(next).toContainText("Due in 5,000 km");

  // It cannot go down, and what was typed stays.
  await actions.getByRole("button", { name: "Odometer" }).click();
  const reading = dialog.getByLabel("Odometer now, in km");
  await reading.fill("39000");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("already read 40,000 km", { timeout: 20_000 });
  await expect(reading).toHaveValue("39000");
  await reading.fill("45,200");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  await expect(next).toContainText("200 km overdue");
  await expect(panel.getByTestId("item-panel-history")).toContainText("Odometer at 45,200 km");
  await shot(page, "panel");

  await page.goto("/assets/attention");
  await expect(page.getByTestId("attention-list")).toContainText("200 km overdue", { timeout: 20_000 });

  // A mistyped reading is put right on its page.
  await page.goto(`/assets/${id}`);
  const card = page.getByTestId("asset-maintenance").filter({ visible: true }).first();
  await expect(card).toContainText("Every 5,000 km or 6 months", { timeout: 20_000 });
  await card.getByTestId("odometer-readings").locator("summary").click();
  await card.getByRole("button", { name: "Correct 45,200 km" }).click();
  await card.getByLabel(/^Reading on/).fill("42,000");
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card).toContainText("Due in 3,000 km", { timeout: 20_000 });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/assets?asset=${id}`);
  await expect(page.getByTestId("vehicle-odometer").filter({ visible: true })).toContainText("42,000 km", { timeout: 20_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await shot(page, "phone");
});
