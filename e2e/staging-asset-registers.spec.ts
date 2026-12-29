import { expect, test, type Page } from "playwright/test";

/**
 * Asset registers on STAGING: each group is a list of its own, an
 * administrator gives Furniture to a department, and someone in it adds
 * furniture (a second person approves), sees nothing of ICT, loses cost and
 * changes on View only, and loses everything once taken off.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_NAME = process.env.E2E_EMPLOYEE_NAME ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const FURNITURE = /Furniture & (Office Equipment|Appliances)/;
const MODEL = `Registerchair${Date.now().toString(36)}`;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

let ictAsset = "";
let chair = "";

const shown = (page: Page, testId: string) => page.getByTestId(testId).filter({ visible: true }).first();
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/registers-${name}.png`, fullPage: true });
};

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** Opens the Furniture card's panel on Who manages what. */
async function openFurniture(page: Page) {
  await page.goto("/assets/access");
  const card = page.getByTestId("register-access-card").filter({ hasText: FURNITURE, visible: true });
  const panel = page.getByTestId("register-access-panel");
  await expect(async () => {
    await card.getByRole("button", { name: /who manages/ }).click({ timeout: 2_000 });
    await expect(panel).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  return { card, panel };
}

async function save(page: Page) {
  const panel = page.getByTestId("register-access-panel");
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/^Saved who manages/).first()).toBeVisible({ timeout: 15_000 });
  await expect(panel).toHaveCount(0);
}

test("each register is a list of its own, with its own column and export", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/assets/setup?view=categories");
  const suggested = page.getByTestId("asset-setup-suggested");
  if (await suggested.count()) {
    await suggested.getByRole("button", { name: "Add suggested groups and categories" }).click();
    await expect(page.getByText(/^Added \d+/).first()).toBeVisible({ timeout: 15_000 });
  }
  await page.goto("/assets");
  const registers = page.locator("#ec-context-dock").getByRole("group", { name: "Registers", exact: true });
  const tabs = shown(page, "asset-count-filters");
  const header = (name: string) => page.getByRole("columnheader", { name, exact: true }).filter({ visible: true }).first();
  await expect(tabs.getByRole("link", { name: /^(Everything|Equipment) \d+$/ }).first()).toHaveAttribute("aria-current", "page");
  await expect(header("Register / count")).toBeVisible();
  await shot(page, "everything");

  await registers.getByRole("link", { name: /^ICT/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "ICT" })).toBeVisible({ timeout: 15_000 });
  await expect(header("Warranty / count")).toBeVisible();
  const row = page.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true }).first();
  ictAsset = new URL(`https://x${await row.getAttribute("href")}`).searchParams.get("asset") ?? "";
  expect(ictAsset).not.toBe("");
  // Filtering keeps the register open.
  await shown(page, "asset-count-filters").getByRole("link", { name: /^Ready \d+$/ }).click();
  await expect(page).toHaveURL(/register=.*status=AVAILABLE|status=AVAILABLE.*register=/);
  await expect(page.getByRole("heading", { level: 1, name: "ICT" })).toBeVisible();
  await page.getByRole("button", { name: "More for items" }).filter({ visible: true }).click();
  await expect(page.getByRole("menuitem", { name: "Download equipment in Excel" })).toBeVisible();
  await page.keyboard.press("Escape");
  await shot(page, "ict");
});

test("Furniture goes to a department: someone in it sees, adds and nothing else", async ({ page, browser }) => {
  await signIn(page, ADMIN);
  const { card, panel } = await openFurniture(page);
  // Their department, read from the person's own line in the list of people.
  const people = panel.getByLabel("Add a person", { exact: true });
  const line = (await people.locator("option").allTextContents()).find((text) => text.startsWith(`${EMPLOYEE_NAME} · `)) ?? "";
  const department = line.split(" · ")[1] ?? "";
  expect(department, `department of ${EMPLOYEE_NAME}`).not.toBe("");
  const departments = panel.getByLabel("Add a department", { exact: true });
  const label = (await departments.locator("option").allTextContents()).find((text) => text === department || text.endsWith(` ${department}`));
  expect(label, `${department} is offered`).toBeTruthy();
  await departments.selectOption({ label: label! });
  const given = panel.getByTestId("register-access-line").filter({ hasText: department }).first();
  await given.getByRole("button", { name: "Manage", exact: true }).click();
  await shot(page, "panel");
  await save(page);
  await expect(card.getByText(department).first()).toBeVisible();
  await expect(card.getByText("Manage", { exact: true })).toBeVisible();
  await shot(page, "who-manages");

  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const emp = await context.newPage();
  await signIn(emp, EMPLOYEE);
  await emp.goto("/assets");
  await expect(emp.getByRole("heading", { level: 1, name: FURNITURE })).toBeVisible({ timeout: 15_000 });
  await expect(emp.locator("#ec-context-dock").getByRole("group", { name: "Registers", exact: true }).getByRole("link")).toHaveCount(1);
  await expect(emp.getByRole("columnheader", { name: "Condition / count" }).filter({ visible: true }).or(emp.getByText("Nothing here yet.")).first()).toBeVisible();
  await emp.goto(`/assets/${ictAsset}`);
  await expect(emp.getByText("Page not found").first()).toBeVisible({ timeout: 15_000 });
  await emp.goto("/assets/receive");
  await expect(emp.getByText("Page not found").first()).toBeVisible({ timeout: 15_000 });

  await emp.goto("/assets/new");
  const form = shown(emp, "asset-form");
  const category = form.locator('select[name="categoryDefinitionId"]');
  // The page streams: wait for the list before reading it.
  await expect(category.locator("option", { hasText: "Office chairs" })).toHaveCount(1, { timeout: 15_000 });
  const offered = (await category.locator("option").allTextContents()).map((text) => text.trim());
  expect(offered).not.toContain("Laptops");
  await expect(form.locator('select[name="assetType"]')).toHaveCount(0);
  await expect(async () => {
    await category.selectOption({ label: (await category.locator("option").allTextContents()).find((text) => text.trim() === "Office chairs")! });
    await expect(form.getByText(/Looked after by Furniture/)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await form.locator('input[name="manufacturer"]').fill("E2E");
  await form.locator('input[name="modelName"]').fill(MODEL);
  await form.locator('input[name="purchaseCost"]').fill("1234.56");
  await shot(emp, "new-asset");
  await form.getByRole("button", { name: "Submit for review" }).first().click();
  await emp.waitForURL(/\/assets\/drafts\?submitted=1/, { timeout: 30_000 });
  // Not their own to approve.
  const own = emp.getByTestId("draft-row").filter({ hasText: MODEL, visible: true }).first();
  await expect(own).toBeVisible();
  await expect(own.getByRole("button", { name: "Approve and create" })).toHaveCount(0);

  await page.goto("/assets/drafts");
  await page.getByTestId("draft-row").filter({ hasText: MODEL, visible: true }).first().getByRole("button", { name: "Approve and create" }).click();
  await page.waitForURL(/\/assets\/c[a-z0-9]+/, { timeout: 30_000 });
  chair = new URL(page.url()).pathname.split("/")[2];

  await emp.goto(`/assets/${chair}`);
  // What it cost is on the Purchase tab.
  await emp.getByTestId("asset-detail-tabs").getByRole("button", { name: /^Purchase/ }).click();
  await expect(emp.getByText(/1,?234\.56/).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await context.close();
});

test("View only: the list and the asset, without cost or changes; then taken off", async ({ page, browser }) => {
  await signIn(page, ADMIN);
  const first = await openFurniture(page);
  await first.panel.getByRole("button", { name: "View only", exact: true }).first().click();
  await save(page);

  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
  const emp = await context.newPage();
  await signIn(emp, EMPLOYEE);
  await emp.goto("/assets");
  await expect(emp.getByRole("heading", { level: 1, name: FURNITURE })).toBeVisible({ timeout: 15_000 });
  await expect(emp.getByText(MODEL).filter({ visible: true }).first()).toBeVisible();
  await expect(emp.getByRole("link", { name: "New asset" })).toHaveCount(0);
  expect(await emp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await shot(emp, "view-only-phone");
  await emp.goto(`/assets/${chair}`);
  await expect(emp.getByText(MODEL).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  expect(await emp.content()).not.toMatch(/1,?234\.56/);
  await emp.goto("/assets/new");
  await expect(emp.getByText("Page not found").first()).toBeVisible({ timeout: 15_000 });

  const last = await openFurniture(page);
  await last.panel.getByRole("button", { name: /^Remove / }).first().click();
  await save(page);
  await expect(last.card.getByText("Nobody chosen yet.")).toBeVisible();
  await emp.goto("/assets");
  await expect(emp.getByText("Page not found").first()).toBeVisible({ timeout: 15_000 });
  await context.close();
});
