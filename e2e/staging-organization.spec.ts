import { expect, test, type Page } from "playwright/test";
import { LEAVE_GOVERNED } from "./leave-mode";

/**
 * Organization page on STAGING: tabs, clickable tiles, the position panel
 * with per-person reporting and manager cover ("next in line"), and the old
 * edit places now pointing here. Sets a cover and removes it again.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE_MS = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE_MS });
}

/** Tabs (the people area can briefly keep a second copy of the page). */
function tab(page: Page, name: string) {
  return page.getByTestId(`org-tab-${name}`).filter({ visible: true }).first();
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test("tabs, tiles and the position panel", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/structure");
  await expect(tab(page, "chart")).toHaveAttribute("aria-selected", "true", { timeout: SETTLE_MS });
  await shot(page, "org-chart");

  await tab(page, "structure").click();
  await expect(page).toHaveURL(/tab=structure/);
  // A tile opens the matching tab.
  await page.getByRole("button", { name: /^No manager set:/ }).click();
  await expect(tab(page, "attention")).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/tab=attention/);
  // The Vacant tile counts what the list shows.
  const vacant = Number((await page.getByRole("button", { name: /^Vacant:/ }).getAttribute("aria-label"))!.match(/\d+/)![0]);
  const heading = page.getByRole("heading", { name: /^Vacant positions/ });
  if (vacant) await expect(heading).toContainText(`· ${vacant}`); else await expect(heading).toHaveCount(0);
  await shot(page, "org-attention");

  // A staff position, not a Board seat, opens its panel.
  await tab(page, "structure").click();
  await page.locator('[role="tabpanel"] li button').filter({ hasText: /Reports to/ }).first().click();
  const panel = page.getByTestId("org-position-details");
  await expect(panel).toBeVisible({ timeout: SETTLE_MS });
  await expect(panel.getByRole("heading", { name: "Reports to" })).toBeVisible();
  await expect(page).toHaveURL(/position=/);
  await shot(page, "org-position-panel");

  // Search on the chart opens the panel for the match.
  await page.keyboard.press("Escape");
  await tab(page, "chart").click();
  await page.getByLabel("Chart view").filter({ visible: true }).first().selectOption("positions");
  const search = page.getByLabel("Find on the chart").filter({ visible: true }).first();
  await search.fill("manager");
  await search.press("Enter");
  await expect(page.getByTestId("org-position-details")).toBeVisible({ timeout: SETTLE_MS });
});

test("People chart: one card per person, no false vacancies", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/structure");
  const chart = page.getByTestId("organisation-chart").filter({ visible: true }).first();
  await expect(chart).toBeVisible({ timeout: SETTLE_MS });
  await expect(async () => { expect(await chart.locator('[data-node^="e:"]').count()).toBeGreaterThan(3); }).toPass({ timeout: SETTLE_MS });
  // A held position (e.g. General Manager) never shows as vacant.
  const vacant = await chart.locator('[data-node^="p:"] .gov-node-card').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label") ?? ""));
  expect(vacant.filter((title) => /General Manager/.test(title))).toEqual([]);
  // EdgeConnect product brand: the only brand in the global header (no
  // organisation logo or name; staging has its own badge), and the product
  // signature (year and version) in the account menu.
  await expect(page.getByTestId("header-product-brand").filter({ visible: true }).first()).toContainText("EdgeConnect");
  const header = page.locator('[data-slot="shell-header"]').filter({ visible: true }).first();
  await expect(header).not.toContainText("TURHC");
  await expect(header.getByTestId("environment-badge")).toHaveText(/staging/i);
  await page.getByTestId("profile-badge").click();
  const footer = page.getByTestId("account-product-info");
  const attribution = footer.getByTestId("product-attribution");
  await expect(attribution).toHaveText("A product of Inverted Edge Solutions Limited");
  await expect(attribution).toHaveAttribute("href", "https://inverted-edge.com/");
  await expect(attribution).toHaveAttribute("target", "_blank");
  await expect(footer).toContainText(`© ${new Date().getFullYear()}`);
  await expect(footer.getByTestId("build-label")).toHaveText(/^v\d+\.\d+\.\d+/);
  await shot(page, "org-people-chart");
});

test("set and remove a person's backup approver", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/structure?tab=attention");
  await expect(tab(page, "attention")).toHaveAttribute("aria-selected", "true", { timeout: SETTLE_MS });
  const setButton = page.getByRole("button", { name: "Set approval path" }).first();
  test.skip(!(await setButton.count()), "everyone already has a backup approver");
  await setButton.click();

  const dialog = page.getByTestId("approval-path");
  await expect(dialog).toBeVisible({ timeout: SETTLE_MS });
  const select = dialog.getByRole("combobox", { name: /is away, goes to/ });
  const options = await select.locator("option").allInnerTexts();
  const choice = options.find((label) => label && !label.startsWith("Not set"));
  expect(choice, "someone to choose as backup").toBeTruthy();
  await select.selectOption({ label: choice! });
  const backupName = choice!.split(" · ")[0]!;
  if (LEAVE_GOVERNED) {
    // Workflow Studio decides the rest of the route, so the dialog says so instead of listing it.
    await expect(dialog).toContainText("Then the rest of the workflow");
    await expect(dialog.getByTestId("approval-path-route")).toHaveCount(0);
  } else {
    await expect(dialog.getByTestId("approval-path-route")).toContainText(backupName);
  }
  await shot(page, "org-approval-path");
  await page.getByRole("button", { name: "Save path" }).click();
  await expect(page.getByText(/Approval path saved/)).toBeVisible({ timeout: SETTLE_MS });

  // Shown read-only on the routing settings page.
  await page.goto("/people/leave/workflow/routing");
  await expect(page.getByRole("table", { name: "Backup approvers" })).toContainText(backupName, { timeout: SETTLE_MS });

  // Remove it again: the person is first in the Backup approvers table.
  const employee = (await page.getByRole("table", { name: "Backup approvers" }).locator("tbody tr").first().locator("td").first().innerText()).trim();
  await page.goto("/people/structure");
  const search = page.getByLabel("Find on the chart").filter({ visible: true }).first();
  await search.fill(employee.split(" ")[0]!);
  await search.press("Enter");
  await page.getByRole("button", { name: "Approval path", exact: true }).click();
  const again = page.getByTestId("approval-path");
  await expect(again).toBeVisible({ timeout: SETTLE_MS });
  await again.getByRole("combobox", { name: /is away, goes to/ }).selectOption({ value: "" });
  await page.getByRole("button", { name: "Save path" }).click();
  await expect(page.getByText(/Approval path saved/)).toBeVisible({ timeout: SETTLE_MS });
});

test("old links land on the Organization page", async ({ page }) => {
  await signIn(page);
  for (const path of ["/people/structure/departments", "/people/structure/positions"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/people\/structure\?tab=structure/);
    await expect(tab(page, "structure")).toHaveAttribute("aria-selected", "true", { timeout: SETTLE_MS });
  }
  await page.goto("/people/leave/approvals");
  await expect(page.getByRole("button", { name: /Delegate my approvals/ })).toHaveCount(0);
});

test("phone width: no sideways scrolling, panel fits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await page.goto("/people/structure?tab=structure");
  await expect(tab(page, "structure")).toHaveAttribute("aria-selected", "true", { timeout: SETTLE_MS });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await tab(page, "chart").click();
  const chartOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(chartOverflow).toBeLessThanOrEqual(1);
  await shot(page, "org-phone");
});
