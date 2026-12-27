import { expect, test, type Page } from "playwright/test";

import { fillPersonEntry } from "./person-entry";

/**
 * Get set up, on STAGING. Run by deploy/staging/run-setup-e2e.sh:
 * - "existing": the staging copy, which already runs payroll.
 * - "new" and "filled": a new install from an empty database, before and
 *   after the script files a department, a position, a person and holidays.
 */
const PHASE = process.env.E2E_SETUP_PHASE ?? "";
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const PAGE = "/settings/setup";
const SETTLE = { timeout: 45_000 };

test.skip(!PHASE || !ADMIN || !PASSWORD, "run by run-setup-e2e.sh");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 20_000, navigationTimeout: 60_000 });
test.describe.configure({ mode: "serial" });

async function signIn(page: Page, password = PASSWORD) {
  await page.goto("/login");
  await page.locator('input[name="email"]').fill(ADMIN);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}
async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/setup-${name}.png`, fullPage: true });
}
async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}
const step = (page: Page, id: string) => page.getByTestId(`setup-step-${id}`);
/** Finished groups are folded; open them to read their steps. */
async function unfold(page: Page) {
  const show = page.locator('[data-testid^="setup-group-"] > div > button[aria-expanded="false"]');
  while (await show.count()) await show.first().click();
}
const list = (page: Page) => page.getByTestId("setup-checklist");

test("an organisation already paying people sees the page but no card", async ({ page }) => {
  test.skip(PHASE !== "existing");
  await signIn(page);
  await page.goto("/");
  await expect(page.getByTestId("customize-home")).toBeVisible(SETTLE);
  await expect(page.getByTestId("home-setup")).toHaveCount(0);
  await page.goto("/settings");
  await page.locator(`main a[href="${PAGE}"]`).first().click();
  await page.waitForURL(`**${PAGE}`);
  await expect(page.getByRole("heading", { name: "Get set up", level: 1 })).toBeVisible();
  await expect(list(page)).toBeVisible();
  await noSideScroll(page);
  await shot(page, "existing");
});

test("a new install shows what is left, and takes answers back", async ({ page }) => {
  test.skip(PHASE !== "new");
  test.setTimeout(240_000);
  await signIn(page, "Password123456");
  await page.locator("#currentPassword").fill("Password123456");
  await page.locator("#newPassword").fill(PASSWORD);
  await page.locator("#confirmPassword").fill(PASSWORD);
  await page.getByRole("button", { name: "Save new password" }).click();
  await page.waitForURL((url) => !url.pathname.includes("password"));
  if (page.url().includes("/login")) await signIn(page);
  await page.goto("/setup");
  await page.locator("#org-name").fill("Northgate Supplies Ltd");
  await page.getByTestId("organization-setup").locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname === "/");

  const card = page.getByTestId("home-setup");
  await expect(card).toContainText("1 of 10 done", SETTLE);
  await expect(card).toContainText("Next: departments and positions");
  await noSideScroll(page);
  await shot(page, "1-home");
  await card.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL(`**${PAGE}`);

  await expect(list(page)).toContainText("1 of 10 done");
  await expect(step(page, "organisation")).toContainText("Northgate Supplies Ltd");
  // General comes with every install; the Board does too, and does not count.
  await expect(step(page, "departments")).toContainText("1 department, 0 positions");
  await expect(step(page, "second-person")).toContainText("Only you can prepare and approve");
  await expect(step(page, "people")).toContainText("Nobody yet");
  await expect(step(page, "rates")).toContainText("not checked");
  await noSideScroll(page);
  await shot(page, "2-page");

  await page.getByRole("button", { name: "Start Check the PAYE" }).click();
  await step(page, "rates").getByRole("button", { name: "I have checked them" }).click();
  await expect(page.getByText("Rates marked as checked by you today.")).toBeVisible(SETTLE);
  await expect(step(page, "rates")).toContainText("Checked by", SETTLE);
  await expect(list(page)).toContainText("2 of 10 done");
  await shot(page, "3-checked");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(step(page, "rates")).toContainText("not checked", SETTLE);
  await expect(list(page)).toContainText("1 of 10 done");

  await page.getByRole("button", { name: "Start Paying through the bank" }).click();
  await step(page, "bank").getByRole("button", { name: "We don’t need this" }).click();
  await expect(list(page)).toContainText("1 of 9 done", SETTLE);
  await expect(page.getByTestId("setup-skipped")).toContainText("Paying through the bank");
  await page.reload();
  await expect(page.getByTestId("setup-skipped")).toContainText("Paying through the bank");
  await page.getByRole("button", { name: "Put Paying through the bank back" }).click();
  await expect(list(page)).toContainText("1 of 10 done", SETTLE);
  await expect(page.getByTestId("setup-skipped")).toHaveCount(0);
});

test("every button leads to a page that opens", async ({ page }) => {
  test.skip(PHASE !== "new");
  test.setTimeout(240_000);
  await signIn(page);
  await page.goto(PAGE);
  const links = new Set<string>();
  for (const id of ["organisation", "departments", "second-person", "leave", "people", "managers", "rates", "filing", "bank", "pay-details", "email", "backups", "colours"]) {
    if (!(await step(page, id).locator("a").count())) await step(page, id).getByRole("button").first().click();
    for (const link of await step(page, id).locator("a").all()) links.add((await link.getAttribute("href"))!);
  }
  expect(links.size).toBe(15);
  for (const href of links) {
    const response = await page.goto(href);
    expect(response?.status(), href).toBe(200);
    await expect(page.locator("h1").first(), href).toBeVisible(SETTLE);
    await expect(page.getByText(/page not found|something went wrong/i), href).toHaveCount(0);
  }
});

test("steps tick themselves off, and the card can be hidden and brought back", async ({ page }) => {
  test.skip(PHASE !== "filled");
  test.setTimeout(180_000);
  await signIn(page);
  await page.goto(PAGE);
  // Everything in "Your people" is done, so it is folded away.
  await expect(page.getByTestId("setup-group-people")).toContainText("All 3 done");
  await expect(step(page, "people")).toHaveCount(0);
  await shot(page, "4-filled");
  await unfold(page);
  await expect(step(page, "departments")).toContainText("2 departments, 1 position");
  await expect(step(page, "leave")).toHaveAttribute("data-done", "true");
  await expect(step(page, "people")).toContainText("1 person");
  await expect(step(page, "managers")).toContainText("Everyone has a manager");
  await expect(step(page, "pay-details")).toContainText("0 of 1 ready to be paid");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(list(page)).toBeVisible();
  await noSideScroll(page);
  await shot(page, "5-phone");
  await page.goto("/");
  await expect(page.getByTestId("home-setup")).toBeVisible(SETTLE);
  await noSideScroll(page);
  await shot(page, "6-home-phone");
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.getByRole("button", { name: "Hide Get set up from Home" }).click();
  await expect(page.getByTestId("home-setup")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.getByTestId("customize-home")).toBeVisible(SETTLE);
  await expect(page.getByTestId("home-setup")).toHaveCount(0);
  await page.getByTestId("customize-home").click();
  await page.getByRole("switch", { name: "Get set up" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("home-setup")).toBeVisible(SETTLE);
});

test("the only administrator can add the first person who signs in", async ({ page }) => {
  test.skip(PHASE !== "first-person");
  test.setTimeout(180_000);
  await signIn(page);
  await page.goto(PAGE);
  if (!(await step(page, "second-person").locator("a").count())) await step(page, "second-person").getByRole("button").first().click();
  await expect(step(page, "second-person").locator('a[href="/people/employees/new"]')).toBeVisible();
  await shot(page, "7-second-person-step");
  await page.goto("/people/employees/new");
  const entry = await fillPersonEntry(page, { first: "Cara", last: "Lewis", email: "cara.lewis@example.test", start: "2026-02-02" });
  await entry.finish();
  await page.waitForURL("**/people/drafts?submitted=1");
  await expect(page.getByTestId("draft-approves-own")).toContainText("Nobody else can approve new people yet");
  await noSideScroll(page);
  await shot(page, "8-approve-own");
  await page.setViewportSize({ width: 390, height: 844 });
  await noSideScroll(page);
  await shot(page, "9-approve-own-phone");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByTestId("draft-row").filter({ hasText: "Cara" }).getByRole("button", { name: "Approve and create" }).click();
  await page.waitForURL((url) => /^\/people\/employees\/(?!new)[^/]+$/.test(url.pathname), SETTLE);
  await expect(page.locator("h1").first()).toContainText("Cara", SETTLE);
  await shot(page, "10-person-added");
});
