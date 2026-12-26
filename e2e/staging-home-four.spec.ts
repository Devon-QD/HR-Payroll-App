import { expect, test, type Browser, type Page } from "playwright/test";

import { week } from "./governance-helpers";

/**
 * Four Home additions, on STAGING (writes disposable staging data):
 *  - a contract ending opens in Home's decision card with its choices
 *    (run-e2e.sh moves one staff contract's end to 20 days ahead; nothing is
 *    pressed, so no leaving is started and nothing closes)
 *  - resting on a photo on Home shows who the person is
 *  - quick search (Ctrl+K) offers Plan my leave and shows people's photos
 *  - Plan my leave saves a plan for later, keeps it after a reload, opens it
 *    again and deletes it
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_NAME = process.env.E2E_EMPLOYEE_NAME ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(BASE) || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial", timeout: 180_000 });

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  return page;
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-four-${name}.png`, fullPage: true });
}

/** Step Needs you along with "Later" until `ready` holds for the item in focus. */
async function stepUntil(page: Page, ready: () => Promise<boolean>) {
  const card = page.getByTestId("needs-you-focus");
  await expect(card).toBeVisible();
  for (let turn = 0; turn < 40 && !(await ready()); turn += 1) {
    await card.getByRole("button", { name: "Later" }).click();
  }
  expect(await ready()).toBe(true);
}

test("a contract ending opens in Home's decision card", async ({ browser }) => {
  const page = await signedIn(browser, ADMIN);
  await page.goto("/");
  const card = page.getByTestId("needs-you-focus");
  await expect(card).toBeVisible();
  const ids = (await card.getAttribute("data-item-ids")) ?? "";
  const itemId = ids.split(/\s+/).find((id) => /^contract-[A-Za-z0-9_-]+$/.test(id));
  expect(itemId, "run-e2e.sh moves one staff contract's end 20 days ahead").toBeTruthy();

  const open = card.locator(`[data-item-id="${itemId}"]`);
  await stepUntil(page, () => open.isVisible());
  await open.click();
  const panel = page.getByTestId("home-decision-panel");
  await expect(panel).toBeVisible({ timeout: 30_000 });
  const choices = panel.getByTestId("home-contract-choices");
  await expect(choices).toBeVisible({ timeout: 30_000 });
  await expect(panel).toContainText("Ends");
  await expect(panel).toContainText(/In \d+ days/);
  await expect(choices.getByRole("link", { name: /Renew or extend/ })).toHaveAttribute("href", /\/contracts\/[^/]+\/renew$/);

  await choices.getByRole("button", { name: "Let it end" }).click();
  const form = panel.getByTestId("home-contract-end-form");
  await expect(form).toBeVisible();
  await expect(form).toContainText("End of contract");
  await expect(form.getByLabel("Last working day")).not.toHaveValue("");
  await expect(form.getByRole("button", { name: "Start their leaving" })).toBeEnabled();
  await shot(page, "contract");
  // Not pressed: starting a leaving would close their login on staging.
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
});

test("resting on a photo on Home shows who the person is", async ({ browser }) => {
  const page = await signedIn(browser, ADMIN);
  await page.goto("/");
  const trigger = page.locator('.nx-focus-item[data-state="current"] [data-testid="person-preview-trigger"]');
  await stepUntil(page, () => trigger.isVisible());
  await trigger.hover();
  const preview = page.getByTestId("person-preview");
  await expect(preview).toBeVisible({ timeout: 15_000 });
  await expect(preview.getByRole("link", { name: /Open their profile/ })).toHaveAttribute("href", /^\/people\/employees\//);
  await expect(preview.getByTestId("person-preview-today")).toBeVisible();
  await shot(page, "preview");
});

test("quick search offers Plan my leave and shows people's photos", async ({ browser }) => {
  const page = await signedIn(browser, ADMIN);
  await page.goto("/");
  await page.keyboard.press("Control+k");
  const input = page.getByPlaceholder(/Search people, pages/);
  await expect(input).toBeVisible();
  await input.fill("plan my");
  await expect(page.getByRole("option", { name: /Plan my leave/ })).toBeVisible();

  const surname = EMPLOYEE_NAME.split(/\s+/).filter(Boolean).pop() ?? "";
  test.skip(surname.length < 3, "no employee name to search for");
  await input.fill(surname);
  const person = page.getByRole("option", { name: new RegExp(surname) }).first();
  await expect(person).toBeVisible({ timeout: 15_000 });
  await expect(person.getByTestId("palette-person-photo")).toBeVisible();
  await shot(page, "search");

  await input.fill("plan my");
  await page.getByRole("option", { name: /Plan my leave/ }).click();
  await page.waitForURL(/\/people\/leave\/calendar\?plan=1/);
  await expect(page.getByTestId("leave-planner")).toBeVisible({ timeout: 30_000 });
});

test("a leave plan is saved for later, opened again and deleted", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  const { from, to } = week(40);
  const url = `/people/leave/calendar?view=month&anchor=${from}&plan=1`;
  await page.goto(url);
  const planner = page.getByTestId("leave-planner");
  await expect(planner).toBeVisible({ timeout: 30_000 });

  const day = (iso: string) => page.locator(`[data-planning] button[data-day="${iso}"]`);
  await day(from).click();
  await day(to).click();
  await expect(planner.getByTestId("leave-planner-charged")).toBeVisible({ timeout: 30_000 });
  const save = planner.getByTestId("leave-planner-save");
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText(/Plan saved/)).toBeVisible();
  const saved = planner.getByTestId("leave-planner-saved");
  await expect(saved).toBeVisible();
  await expect(save).toHaveText(/Update saved plan/);

  await page.goto(url);
  await expect(planner.getByTestId("leave-planner-saved")).toBeVisible({ timeout: 30_000 });
  const rows = planner.getByTestId("leave-planner-saved-open");
  const before = await rows.count();
  await rows.last().click();
  await expect(day(from)).toHaveAttribute("aria-pressed", "true");
  await expect(day(to)).toHaveAttribute("aria-pressed", "true");
  await expect(planner.getByTestId("leave-planner-save")).toHaveText(/Update saved plan/);
  await shot(page, "saved-plan");

  // Delete is in the saved plan's ⋯ menu, then the shared Delete window (v0.215.0).
  await planner.getByRole("button", { name: /More for the saved plan/ }).last().click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Saved plan deleted.")).toBeVisible();
  await expect(rows).toHaveCount(before - 1);
});
