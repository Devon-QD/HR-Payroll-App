import { expect, test, type Page } from "playwright/test";

/**
 * Who manages what on STAGING, the one place to give a register: Asset setup
 * points to it, people listed before are shown with no access until someone
 * decides, an empty register says so, and adding someone whose role already
 * covers everything says so.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const STAMP = Date.now().toString(36);
const EMPTY = `Empty ${STAMP}`;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.setTimeout(150_000);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000 });

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/who-manages-${name}.png`, fullPage: true });
};
const phone = async (page: Page, name: string) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, `${name}-phone`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name} fits a phone`).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
};

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
});

test("an empty register warns, and so does adding someone whose role covers it", async ({ page }) => {
  await page.goto("/assets/setup?add=1");
  const add = page.getByTestId("asset-setup-panel");
  await add.locator('input[name="code"]').fill(`E${STAMP}`);
  await add.locator('input[name="name"]').fill(EMPTY);
  await add.getByRole("button", { name: "Add group" }).click();
  const row = page.getByTestId("asset-group-list").getByRole("link").filter({ hasText: EMPTY });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.click();
  await expect(add.getByRole("heading", { name: "Who manages it" })).toBeVisible({ timeout: 15_000 });
  await expect(add.getByRole("button", { name: "Add member" })).toHaveCount(0);
  await shot(page, "setup");
  await add.getByRole("link", { name: "Who manages what" }).click();
  await page.waitForURL(/\/assets\/access/);

  const card = page.getByTestId("register-access-card").filter({ hasText: EMPTY });
  await expect(card.getByTestId("register-empty")).toContainText("opens nothing", { timeout: 15_000 });
  const panel = page.getByTestId("register-access-panel");
  await expect(async () => {
    await card.getByRole("button", { name: /who manages/ }).click({ timeout: 2_000 });
    await expect(panel).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await expect(panel.getByTestId("register-empty")).toBeVisible();

  // Someone who manages everything through their role: named at the top of the page.
  const covered = (await page.getByTestId("register-full-access").locator("li").filter({ hasText: "Manage" }).locator("span").first().textContent())!.trim();
  const people = panel.getByLabel("Add a person", { exact: true });
  const label = (await people.locator("option").allTextContents()).find((text) => text.startsWith(`${covered} · `))!;
  await people.selectOption({ label });
  await expect(panel.getByTestId("register-already-covered")).toContainText("Their role already gives them all of this");
  await shot(page, "panel");
  await phone(page, "panel");
  await panel.getByRole("button", { name: "Cancel" }).click();
  await shot(page, "board");
  await phone(page, "board");
});

test("someone listed before gets nothing until it is given, and can be taken off", async ({ page }) => {
  await page.goto("/assets/access");
  await expect(page.getByTestId("register-access-card").first()).toBeVisible({ timeout: 15_000 });
  const listed = page.getByTestId("register-listed").filter({ hasText: "no access" }).first();
  test.skip((await listed.count()) === 0, "nobody was listed in this copy of the data");
  await shot(page, "listed");
  const name = (await listed.locator("li span span").first().textContent())!.trim();
  const give = listed.getByRole("button", { name: `Give access to ${name}` });
  if (await give.count()) {
    const panel = page.getByTestId("register-access-panel");
    await expect(async () => {
      await give.click({ timeout: 2_000 });
      await expect(panel).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await expect(panel.getByTestId("register-access-line").filter({ hasText: name })).toBeVisible();
    await panel.getByRole("button", { name: "Cancel" }).click();
    // Nothing was given by opening it.
    await expect(listed.getByText(name)).toBeVisible();
  }
  const count = await page.getByRole("button", { name: `Take ${name} off the list` }).count();
  await listed.getByRole("button", { name: `Take ${name} off the list` }).click();
  await expect(page.getByRole("button", { name: `Take ${name} off the list` })).toHaveCount(count - 1, { timeout: 15_000 });
});
