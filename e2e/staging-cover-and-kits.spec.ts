import { expect, test, type Page } from "playwright/test";

/**
 * Cover and starter kits on STAGING: someone covers a register until a day and
 * it can be ended early; a kit is made once and one tap at the counter puts its
 * supplies on the ticket and asks which piece of equipment to give.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const KIT = `New staff ${Date.now().toString(36)}`;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.setTimeout(150_000);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000 });

const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/cover-kits-${name}.png`, fullPage: true });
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

test("someone covers a register until a day, and it can end early", async ({ page }) => {
  await page.goto("/assets/access");
  const card = page.getByTestId("register-access-card").first();
  const panel = page.getByTestId("register-access-panel");
  const open = () =>
    expect(async () => {
      await card.getByRole("button", { name: /who manages/ }).click({ timeout: 2_000 });
      await expect(panel).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
  await open();
  const who = panel.getByLabel("Who covers");
  const name = (await who.locator("option").nth(1).textContent())!.split(" · ")[0]!;
  await who.selectOption({ index: 1 });
  const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  await panel.getByLabel("Last day").fill(soon);
  await shot(page, "cover-panel");
  await phone(page, "cover-panel");
  await panel.getByRole("button", { name: "Add cover" }).click();
  await expect(card.getByTestId("register-cover").filter({ hasText: `${name} covers until` })).toBeVisible({ timeout: 15_000 });
  await shot(page, "cover-card");

  // The same days twice is refused.
  await open();
  await who.selectOption({ index: 1 });
  await panel.getByLabel("Last day").fill(soon);
  await panel.getByRole("button", { name: "Add cover" }).click();
  await expect(page.getByText(/already covers/).first()).toBeVisible({ timeout: 15_000 });
  await panel.getByRole("button", { name: `End cover by ${name}` }).first().click();
  await expect(card.getByTestId("register-cover").filter({ hasText: name })).toHaveCount(0, { timeout: 15_000 });
});

test("a starter kit goes on the counter's ticket in one tap", async ({ page }) => {
  await page.goto("/assets/inventory/settings/kits");
  const form = page.getByTestId("kit-form").last();
  const add = form.getByLabel("Add to the kit");
  await form.getByLabel("Name").fill(KIT);
  const kind = (await add.locator('option[value^="asset:"]').allTextContents()).find((text) => /laptop/i.test(text))!;
  await add.selectOption({ label: kind });
  const supply = await add.locator('option[value^="item:"]').first().textContent();
  await add.selectOption(await add.locator('option[value^="item:"]').first().getAttribute("value") as string);
  await form.getByLabel(`How many ${supply}`).fill("2");
  await shot(page, "kit-form");
  await phone(page, "kit-form");
  await form.getByRole("button", { name: "Add kit" }).click();
  await expect(page.getByTestId("kit-row").filter({ hasText: KIT })).toContainText(`1 × ${kind}, 2 × ${supply}`, { timeout: 15_000 });

  await page.goto("/assets/inventory/quick");
  await page.getByTestId("quick-kits").getByRole("button", { name: new RegExp(KIT) }).click();
  const ticket = page.getByTestId("quick-ticket");
  await expect(ticket.getByLabel(`Quantity of ${supply}`)).toHaveValue("2");
  const ask = ticket.getByTestId("quick-kit-ask");
  await expect(ask).toContainText(`Choose from ${kind}`);
  await shot(page, "counter");
  await phone(page, "counter");
  const choose = ask.locator("select");
  if (await choose.count()) await choose.selectOption({ index: 1 });
  else await ask.getByRole("button", { name: `Leave out ${kind}` }).click();
  await expect(ask).toHaveCount(0);

  await page.goto("/assets/inventory/settings/kits");
  const row = page.getByTestId("kit-row").filter({ hasText: KIT });
  await row.getByRole("button", { name: `Edit ${KIT}` }).click();
  await row.getByLabel(`How many ${supply}`).fill("3");
  await row.getByRole("button", { name: "Save kit" }).click();
  await expect(row).toContainText(`3 × ${supply}`, { timeout: 15_000 });
});
