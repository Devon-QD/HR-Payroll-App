import { expect, test, type Page } from "playwright/test";

/**
 * The Registers page on STAGING: what belongs to each register, how it is
 * tracked and who manages it, chosen in one panel, with the gaps offered on top.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const STAMP = Date.now().toString(36);
const NAME = `Kinds ${STAMP}`;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.setTimeout(150_000);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000 });

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/registers-page-${name}.png`, fullPage: true });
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

test("the gaps are offered, and only the ticked ones are filled", async ({ page }) => {
  await page.goto("/assets/access");
  await expect(page.getByTestId("register-access-card").first()).toBeVisible({ timeout: 15_000 });
  const offered = page.getByTestId("register-suggestions");
  await shot(page, "suggestions");
  await phone(page, "suggestions");
  test.skip((await offered.count()) === 0, "nothing to suggest in this copy of the data");
  const rows = offered.locator("li");
  const count = await rows.count();
  const kept = (await rows.last().locator("span span").first().textContent())!;
  if (count > 1) {
    await expect(async () => {
      await rows.last().getByRole("checkbox").uncheck({ timeout: 2_000 });
      await expect(rows.last().getByRole("checkbox")).not.toBeChecked({ timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
  }
  await offered.getByRole("button", { name: "Use these" }).click();
  await expect(page.getByText(/were not changed/).first()).toBeVisible({ timeout: 15_000 });
  if (count > 1) {
    await expect(rows).toHaveCount(1, { timeout: 15_000 });
    await expect(offered).toContainText(kept);
  } else await expect(offered).toHaveCount(0);
  await shot(page, "after");
});

test("one panel puts kinds in a register and takes them out", async ({ page }) => {
  await page.goto("/assets/setup?add=1");
  const add = page.getByTestId("asset-setup-panel");
  await add.locator('input[name="code"]').fill(`K${STAMP}`);
  await add.locator('input[name="name"]').fill(NAME);
  await add.getByRole("button", { name: "Add group" }).click();
  await expect(page.getByTestId("asset-group-list").getByRole("link").filter({ hasText: NAME })).toBeVisible({ timeout: 15_000 });
  await page.goto("/assets/setup?view=categories&add=1");
  await add.locator('input[name="name"]').fill(`Tents ${STAMP}`);
  await add.getByRole("button", { name: "Add category" }).click();
  await expect(page.getByTestId("asset-category-list").getByRole("link").filter({ hasText: `Tents ${STAMP}` })).toBeVisible({ timeout: 15_000 });

  await page.goto("/assets/access");
  const card = page.getByTestId("register-access-card").filter({ hasText: NAME });
  const panel = page.getByTestId("register-access-panel");
  const open = () =>
    expect(async () => {
      await card.getByRole("button", { name: /who manages/ }).click({ timeout: 2_000 });
      await expect(panel).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
  await open();
  await panel.getByLabel("Add a kind of equipment", { exact: true }).selectOption({ label: `Tents ${STAMP}` });
  await expect(panel.getByTestId("register-kind-line")).toContainText("New here");
  await expect(panel.getByTestId("register-empty")).toHaveCount(0);
  await shot(page, "panel");
  await phone(page, "panel");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(`Saved what belongs to ${NAME}.`).first()).toBeVisible({ timeout: 15_000 });
  await expect(panel).toHaveCount(0);
  await expect(card.getByTestId("register-kinds")).toContainText("Each has its own record");

  await open();
  await panel.getByRole("button", { name: `Take Tents ${STAMP} out of this register` }).click();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card.getByTestId("register-empty")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("register-less-used").locator("summary").click();
  await expect(page.getByTestId("register-less-used").getByRole("link", { name: "Units" })).toBeVisible();
  await phone(page, "board");
});
