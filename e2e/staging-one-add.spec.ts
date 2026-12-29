import { expect, test, type Page } from "playwright/test";

/**
 * One Add on STAGING: the same box finds equipment and supplies. Chairs go
 * for approval as separate records, a stock item is added to the shelf, and
 * something new asks which of the two it is.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const STAMP = Date.now().toString(36);
const ITEM = `Add paper ${STAMP}`;
const CHAIR = `Add chair ${STAMP}`;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.setTimeout(150_000);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000 });

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/one-add-${name}.png`, fullPage: true });
};
const phone = async (page: Page, name: string) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, `${name}-phone`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name} fits a phone`).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
};
/** Types in the box until the page answers (it may still be starting). */
const look = async (page: Page, text: string, answer: "add-found" | "add-nothing" = "add-found") => {
  const box = page.getByLabel("What came in?");
  await expect(async () => {
    await box.fill("");
    await box.fill(text);
    await expect(page.getByTestId(answer)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
};

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
});

test("chairs become separate records for approval, from the Overview", async ({ page }) => {
  await page.goto("/assets/overview");
  await page.getByTestId("overview-quick-actions").getByRole("button", { name: "Add", exact: true }).click();
  await page.waitForURL(/\/assets\/add/);
  await shot(page, "start");
  await look(page, "chair");
  await shot(page, "found");
  await phone(page, "found");
  await page.getByTestId("add-found").getByRole("button", { name: /Office chairs/ }).first().click();
  const entry = page.getByTestId("add-entry");
  await entry.getByLabel("How many").fill("3");
  await entry.getByLabel("Model or description").fill(CHAIR);
  await expect(entry).toContainText("3 separate records");
  await shot(page, "chairs");
  await phone(page, "chairs");
  await entry.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("3 assets sent for review.").first()).toBeVisible({ timeout: 20_000 });
  await expect(entry).toHaveCount(0);
  await page.goto("/assets/attention?view=entries&submitted=1");
  // Sent together, so they wait as one entry; opening it shows each chair.
  const batch = page.getByRole("listitem").filter({ hasText: CHAIR }).first();
  await expect(batch).toContainText("3 assets from a list", { timeout: 15_000 });
  await batch.getByText("See them all").click();
  await shot(page, "waiting");
  await expect(page.getByText(CHAIR).filter({ visible: true })).toHaveCount(3, { timeout: 15_000 });
});

test("something new asks which it is, then more of it is added to the shelf", async ({ page }) => {
  await page.goto("/assets/add");
  await look(page, ITEM, "add-nothing");
  await shot(page, "nothing");
  await page.getByTestId("add-nothing").getByRole("button", { name: /Supplies/ }).click();
  await page.waitForURL(/items\/new\?name=/);
  await expect(page.locator("#item-name")).toHaveValue(ITEM, { timeout: 15_000 });
  await page.locator("#item-category").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Add item" }).click();
  await page.waitForURL((url) => !url.pathname.endsWith("/items/new"), { timeout: 20_000 });

  await page.goto("/assets/add");
  await look(page, ITEM);
  await page.getByTestId("add-found").getByRole("button", { name: new RegExp(ITEM) }).click();
  const entry = page.getByTestId("add-entry");
  await entry.getByLabel("How many").fill("20");
  await expect(entry).toContainText(/0 \S+ there now, 20 \S+ after this/);
  await shot(page, "stock");
  await phone(page, "stock");
  await entry.getByRole("button", { name: "Add to stock" }).click();
  await expect(entry).toHaveCount(0, { timeout: 20_000 });
  await look(page, ITEM);
  await page.getByTestId("add-found").getByRole("button", { name: new RegExp(ITEM) }).click();
  await expect(entry).toContainText(/20 \S+ there now/, { timeout: 15_000 });
});
