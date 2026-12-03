import { expect, test, type Page } from "playwright/test";

/**
 * Record tabs on STAGING: switching tabs keeps the record band on screen
 * (only the body changes) and the HR colour holds on every tab, the
 * Payroll tab included. Read-only.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** Watches the page: did the band ever disappear, and which areas were shown? */
async function watchBand(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __bandGone: boolean; __areas: string[] };
    w.__bandGone = false;
    w.__areas = [];
    const check = () => {
      if (!document.querySelector(".nx-record-band")) w.__bandGone = true;
      const area = document.querySelector("[data-nav-area]")?.getAttribute("data-nav-area") ?? "none";
      if (w.__areas.at(-1) !== area) w.__areas.push(area);
    };
    new MutationObserver(check).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-nav-area"] });
    check();
  });
}

async function bandState(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __bandGone: boolean; __areas: string[] };
    return { gone: w.__bandGone, areas: [...new Set(w.__areas)] };
  });
}

async function openTab(page: Page, name: RegExp, url: RegExp) {
  const nav = page.locator("nav.nx-record-tabs");
  const tab = nav.getByRole("link", { name });
  if (await tab.count()) await tab.first().click();
  else {
    await nav.getByRole("button", { name: /more/i }).first().click();
    await page.getByRole("menuitem", { name }).first().click();
  }
  await expect(page).toHaveURL(url, { timeout: 30_000 });
  await expect(page.locator('.nx-record-tab[aria-current="page"]').first()).toBeVisible();
}

test("employee record: band stays and HR colour holds across tabs", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/people");
  await page.locator('a[href^="/people/employees/"]:not([href$="/new"])').filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/people\/employees\/[^/]+/);
  await expect(page.locator(".nx-record-band").filter({ visible: true }).first()).toBeVisible();
  await watchBand(page);

  await openTab(page, /^history$/i, /\/history$/);
  await openTab(page, /^payroll$/i, /\/people\/employees\/[^/]+\/payroll$/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/record-tabs-payroll.png` });
  await openTab(page, /^overview$/i, /\/people\/employees\/[^/?]+$/);

  const state = await bandState(page);
  expect(state.gone, "the band never left the screen").toBe(false);
  expect(state.areas).toEqual(["hr"]);
});

test("My Profile: band stays and HR colour holds across tabs", async ({ page }) => {
  test.skip(!EMPLOYEE, "Set E2E_EMPLOYEE_EMAIL");
  await signIn(page, EMPLOYEE);
  await page.goto("/me");
  await expect(page.locator(".nx-record-band").filter({ visible: true }).first()).toBeVisible();
  await page.evaluate(() => {
    for (const band of document.querySelectorAll(".nx-record-band")) (band as HTMLElement & { __kept?: boolean }).__kept = true;
  });
  await watchBand(page);

  await openTab(page, /^leave$/i, /\/me\/leave$/);
  await openTab(page, /^payslips$/i, /\/me\/payslips$/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/record-tabs-me-payslips.png` });

  const state = await bandState(page);
  expect(state.gone).toBe(false);
  expect(state.areas).toEqual(["hr"]);
  // The /me band lives in a layout: the very same element survives.
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll(".nx-record-band")].every((band) => Boolean((band as HTMLElement & { __kept?: boolean }).__kept)),
    ),
  ).toBe(true);
});

test("pay run: band stays across its tabs", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/payroll/runs");
  await page.locator('a[href^="/payroll/runs/"]:not([href$="/new"])').filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/payroll\/runs\/[^/]+$/);
  await expect(page.locator(".nx-record-band").filter({ visible: true }).first()).toBeVisible();
  await watchBand(page);

  await openTab(page, /^paysheet$/i, /\/paysheet$/);
  await openTab(page, /^payslips$/i, /\/payslips$/);
  await openTab(page, /^ach$/i, /\/ach$/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/record-tabs-pay-run-ach.png` });

  expect((await bandState(page)).gone, "the band never left the screen").toBe(false);
});

test("History tab: employment bar, key dates and filterable activity", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/people");
  await page.locator('a[href^="/people/employees/"]:not([href$="/new"])').filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/people\/employees\/[^/]+/);
  await expect(page.locator(".nx-record-band").filter({ visible: true }).first()).toBeVisible();
  await openTab(page, /^history$/i, /\/history$/);

  const history = page.getByTestId("employment-history").filter({ visible: true }).first();
  await expect(history).toBeVisible();
  await expect(history.getByTestId("history-bar")).toBeVisible();
  await expect(history.getByTestId("history-key-dates")).toContainText(/Service/);
  const activity = history.getByTestId("history-activity");
  const rows = activity.getByTestId("history-event");
  await expect(rows.first()).toBeVisible();
  const total = await rows.count();

  // Filtering narrows the list to one kind, and All brings everything back.
  const chips = activity.getByRole("group", { name: "Show activity" }).getByRole("button");
  if ((await chips.count()) > 2) {
    await chips.nth(1).click();
    await expect(chips.nth(1)).toHaveAttribute("aria-pressed", "true");
    expect(await rows.count()).toBeLessThanOrEqual(total);
    await chips.first().click();
    await expect(rows).toHaveCount(total);
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/history-employee.png`, fullPage: true });
});

test("My Profile History: own bar and activity, phone layout", async ({ page }) => {
  test.skip(!EMPLOYEE, "Set E2E_EMPLOYEE_EMAIL");
  await signIn(page, EMPLOYEE);
  await page.goto("/me/history");
  const history = page.getByTestId("employment-history").filter({ visible: true }).first();
  await expect(history).toBeVisible();
  await expect(history.getByTestId("history-activity").getByTestId("history-event").first()).toBeVisible();
  // Employees never see the renewal decision (that's for HR and the manager).
  await expect(history).not.toContainText("Renewal decision due");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/history-me.png`, fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(history.getByTestId("history-key-dates")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "no sideways scrolling on a phone").toBeLessThanOrEqual(1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/history-me-phone.png`, fullPage: true });
});
