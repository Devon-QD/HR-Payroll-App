import { expect, test, type Page } from "playwright/test";

/**
 * Probation decided from Home's side panel, on STAGING (writes disposable
 * staging data): HR opens a probation ending in Needs you, extends it in the
 * panel without leaving Home, the item goes, and the decision is withdrawn
 * again so the contract is left as it was found.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-probation-${name}.png`, fullPage: true });
}

/** Saved: the panel says so and opens the next decision (or closes after the only one). */
async function savedFromHome(page: Page) {
  const panel = page.getByTestId("home-decision-panel");
  const saved = page.getByTestId("home-decision-saved");
  await expect.poll(async () => (await saved.count()) > 0 || (await panel.count()) === 0, { timeout: 30_000 }).toBe(true);
  if (await panel.count()) {
    await expect(saved).toContainText("Saved:");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  }
}

test("HR extends a probation from Home's side panel", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/");
  const card = page.getByTestId("needs-you-focus");
  await expect(card).toBeVisible();
  const open = card.locator('[data-item-id^="probation-"]:not([data-item-id^="probation-leaver-"])');
  for (let turn = 0; turn < 30 && !(await open.isVisible()); turn += 1) {
    await card.getByRole("button", { name: "Later" }).click();
  }
  await expect(open, "run-e2e.sh sets up probations ending soon").toBeVisible();
  const itemId = (await open.getAttribute("data-item-id"))!;
  const url = page.url();
  await open.click();

  const panel = page.getByTestId("home-decision-panel");
  const form = panel.getByTestId("probation-decision-form");
  await expect(form).toBeVisible({ timeout: 30_000 });
  await expect(panel).toContainText(/Probation (ends|ended)/);
  const decisionUrl = (await page.getByRole("link", { name: "Open the full page" }).getAttribute("href"))!;
  expect(decisionUrl).toMatch(/\/contracts\/[^/]+\/probation$/);

  await form.getByRole("radio", { name: /Extend probation/ }).check();
  await form.getByRole("button", { name: /^1 month$/ }).click();
  await form.getByLabel("Reason").fill("Staging test: decided from Home");
  await shot(page, "panel");
  await form.getByRole("button", { name: "Extend probation" }).click();

  await savedFromHome(page);
  expect(page.url()).toBe(url);
  await page.reload();
  await expect(page.locator(`[data-item-id="${itemId}"]`)).toHaveCount(0);

  // Leave the contract as it was found.
  const contractUrl = decisionUrl.replace(/\/probation$/, "");
  await page.goto(contractUrl);
  const decisions = page.getByTestId("probation-decisions");
  await expect(decisions.getByText(/Probation extended/).first()).toBeVisible();
  await decisions.getByRole("button", { name: "Withdraw" }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Staging test");
  await page.getByRole("button", { name: "Withdraw decision" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(decisions.getByRole("button", { name: "Withdraw" })).toHaveCount(0);
});
