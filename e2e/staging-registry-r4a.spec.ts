import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Records & Governance R4a on STAGING (staging data only; never production):
 *  - a capability switched off in Settings → Registry leaves the menu and its page,
 *    and comes back when switched on again
 *  - the type library adds ticked types switched off; a profile shows what it adds
 * Screenshots of the new screens go to E2E_BASELINE_DIR when set.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const RUN = Date.now().toString(36).toUpperCase().slice(-6);

async function signIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  return page;
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/registry-r4a-${name}.png`, fullPage: true });
}

async function saveSettings(page: Page) {
  await page.getByTestId("registry-capabilities").locator("xpath=ancestor::form").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/ is on\./).first()).toBeVisible({ timeout: SETTLE });
}

test("switching Meetings off removes it from the menu and its page, and back on restores it", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings/registry");
  const box = page.getByTestId("registry-capabilities").getByRole("checkbox", { name: /Meetings, submissions and decisions/ });
  await expect(box).toBeChecked();
  await box.uncheck();
  await shot(page, "capabilities");
  await saveSettings(page);

  await page.goto("/registry/meetings");
  await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
  await page.goto("/registry");
  await expect(page.getByRole("link", { name: "Correspondence", exact: true }).first()).toBeVisible({ timeout: SETTLE });
  await expect(page.getByRole("link", { name: "Meetings", exact: true })).toHaveCount(0);

  await page.goto("/settings/registry");
  await page.getByTestId("registry-capabilities").getByRole("checkbox", { name: /Meetings, submissions and decisions/ }).check();
  await saveSettings(page);
  await page.goto("/registry/meetings");
  await expect(page.getByRole("heading", { name: "Meetings" }).first()).toBeVisible({ timeout: SETTLE });
});

test("the type library adds ticked types switched off, and a profile lists what it would add", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/settings/registry");
  await page.getByRole("button", { name: "Type library and profiles" }).click();
  await page.waitForURL(/\/settings\/registry\/library$/, { timeout: SETTLE });

  const picker = page.getByTestId("profile-picker");
  await picker.getByRole("radio", { name: /Construction or engineering/ }).check();
  await expect(page.getByTestId("profile-summary")).toContainText("Variation Order");
  await picker.getByRole("radio", { name: /Small or medium business/ }).check();
  await expect(page.getByTestId("profile-summary")).not.toContainText("Executive Council");

  const library = page.getByTestId("type-library");
  const vo = library.getByRole("checkbox", { name: "Variation Order", exact: true });
  const ir = library.getByRole("checkbox", { name: "Inspection Report", exact: true });
  const fresh = !(await vo.isDisabled());
  if (fresh) {
    await vo.check();
    await ir.check();
    await shot(page, "library");
    await library.getByRole("button", { name: /^Add 2 switched off$/ }).click();
    await expect(page.getByText(/Added 2 types, switched off for you to review/).first()).toBeVisible({ timeout: SETTLE });
  }
  await expect(vo).toBeDisabled({ timeout: SETTLE });
  await expect(vo).toBeChecked();

  await page.goto("/settings/registry");
  const row = page.getByTestId("registry-step-1").locator("li").filter({ hasText: "Variation Order" });
  await expect(row.getByText("Not in use")).toBeVisible({ timeout: SETTLE });
});
