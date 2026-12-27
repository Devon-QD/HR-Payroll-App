import { expect, test, type Page } from "playwright/test";

/**
 * Easier settings and a better phone, on STAGING: searching Settings,
 * approvals explained, choices that follow the person to another browser,
 * and the phone page. Every choice and switch ends as it began.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/easier-${name}.png` });
};
const fitsPhone = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

test("Settings is searched by what is on a page", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/settings");
  const box = page.getByLabel("Find a setting");
  const found = page.getByRole("list", { name: "Settings found" });
  await expect(async () => {
    await box.fill("");
    await box.fill("severance");
    await expect(found).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: SETTLE });
  await expect(found.getByRole("link")).toHaveCount(1);
  await expect(found).toContainText("Pay rules");
  await shot(page, "settings-search");
  await box.fill("zzzz");
  await expect(page.getByText(/No setting matches/)).toBeVisible();
  await box.fill("carry over");
  await expect(found).toContainText("Leave rules");
  await page.setViewportSize({ width: 390, height: 844 });
  await fitsPhone(page);
  await shot(page, "settings-search-phone");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await found.getByRole("link", { name: /Leave rules/ }).click();
  await page.waitForURL(/\/people\/leave\/rules/, { timeout: SETTLE });
});

test("approvals are explained on one page, and Workflow Studio opens on Quick", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page, ADMIN);
  await page.goto("/settings/approvals");
  const card = page.getByTestId("approvals-explained");
  await expect(card).toContainText("Who may sign, and who covers for them?", { timeout: SETTLE });
  await expect(card).toBeVisible({ timeout: SETTLE });
  await shot(page, "approvals");
  await card.getByRole("link", { name: /Change the steps a leave request goes through/ }).click();
  await page.waitForURL(/\/governance\/studio/, { timeout: SETTLE });
  const workflow = page.locator('a[href^="/governance/studio/"]').first();
  if ((await workflow.count()) === 0) return;
  await workflow.click();
  await expect(page.getByRole("group", { name: "Editing level" }).getByRole("button", { name: "quick" })).toHaveAttribute("aria-pressed", "true", { timeout: SETTLE });
  await shot(page, "studio-quick");
});

test("a theme and text size follow the person to another browser", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, EMPLOYEE);
  const pick = async (id: string) => {
    if (!(await page.getByTestId("account-menu").isVisible())) await page.getByTestId("profile-badge").click();
    // The menu applies it at once; the save is the request that follows.
    const saved = page.waitForResponse((response) => response.request().method() === "POST" && response.ok(), { timeout: SETTLE });
    await page.getByTestId(id).click();
    await saved;
  };
  await page.goto("/me");
  const html = page.locator("html");
  const before = { scheme: (await html.getAttribute("data-color-scheme")) ?? "light", density: (await html.getAttribute("data-density")) ?? "comfortable" };
  await pick("color-scheme-dark");
  await pick("density-large");
  try {
    const other = await browser.newContext({ ignoreHTTPSErrors: true });
    const second = await other.newPage();
    await signIn(second, EMPLOYEE);
    await second.goto("/me");
    await expect(second.locator("html")).toHaveAttribute("data-color-scheme", "dark");
    await expect(second.locator("html")).toHaveAttribute("data-density", "large");
    await other.close();
  } finally {
    await pick(`color-scheme-${before.scheme}`);
    await pick(`density-${before.density}`);
  }
});

test("phone alerts are off until the organisation turns them on, and the page says how to install", async ({ page, request }) => {
  test.setTimeout(120_000);
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBe(true);
  expect(await manifest.json()).toMatchObject({ name: "EdgeConnect", display: "standalone" });
  const worker = await request.get("/phone-alerts-sw.js");
  expect(worker.headers()["content-type"]).toContain("javascript");

  await signIn(page, ADMIN);
  await page.goto("/notifications");
  await page.getByRole("button", { name: "On your phone" }).click();
  await page.waitForURL(/\/notifications\/phone/, { timeout: SETTLE });
  await expect(page.getByTestId("install-on-phone")).toContainText("Add to Home Screen");
  await expect(page.getByTestId("phone-alerts")).toContainText("Your organisation has not turned on phone alerts");

  const set = async (on: boolean) => {
    await page.goto("/administration/notifications/phone");
    const form = page.getByTestId("phone-alerts-setting");
    await expect(async () => {
      await form.getByRole("checkbox").setChecked(on);
      await expect(form.getByRole("button", { name: "Save" })).toBeEnabled({ timeout: 1_000 });
    }).toPass({ timeout: SETTLE });
    await shot(page, `phone-setting-${on ? "on" : "off"}`);
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(`Phone alerts are ${on ? "on" : "off"}.`).first()).toBeVisible({ timeout: SETTLE });
  };
  await set(true);
  try {
    await page.goto("/notifications/phone");
    await expect(page.getByTestId("phone-alerts").getByRole("status")).not.toHaveText(/Checking/, { timeout: SETTLE });
    await page.setViewportSize({ width: 390, height: 844 });
    await fitsPhone(page);
    await shot(page, "on-your-phone");
    await page.setViewportSize({ width: 1440, height: 1000 });
  } finally {
    await set(false);
  }
});
