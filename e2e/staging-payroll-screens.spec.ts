import { expect, test, type Page } from "playwright/test";

/** Pay run, Readiness and Salaries on STAGING. Reads only; changes nothing. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

const noSideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [name, width] of [["computer", 1440], ["phone", 390]] as const) {
  test(`pay run, Readiness and Salaries fit a ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page);

    await page.goto("/payroll/runs");
    await expect(page.getByTestId("pay-run-next-step").or(page.getByTestId("no-open-pay-run")).first()).toBeVisible();
    const months = page.getByTestId("past-pay-months");
    // One line per month: no month is listed twice in a year.
    const names = await months.locator("tbody th[scope=row] a").allInnerTexts();
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
    const several = months.getByRole("button", { name: /pay runs in/ }).first();
    if (await several.count()) {
      // Pressed again if the page was not ready for the first press.
      await expect(async () => {
        if ((await several.getAttribute("aria-expanded")) !== "true") await several.click();
        await expect(several).toHaveAttribute("aria-expanded", "true", { timeout: 1_000 });
      }).toPass({ timeout: 20_000 });
      await expect(months.getByRole("link", { name: /^PAY-/ }).first()).toBeVisible();
    }
    expect(await noSideways(page)).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/payroll-screens-runs-${name}.png`, fullPage: true });
    const href = await page.locator('a[href^="/payroll/runs/c"]:visible').first().getAttribute("href");
    await page.goto(href!.split(/[?#]/)[0]!.split("/").slice(0, 4).join("/"));
    // One tracker with seven steps, and one row of totals.
    const tracker = page.getByTestId("who-did-what").filter({ visible: true });
    await expect(tracker).toHaveCount(1);
    await expect(tracker.getByRole("listitem")).toHaveCount(7);
    await page.getByTestId("pay-run-totals-fold").locator("summary").first().click();
    const totals = page.getByTestId("pay-run-totals");
    for (const label of ["Gross", "PAYE", "NIS", "Health Surcharge", "Other deductions", "Net pay"]) {
      await expect(totals.getByText(label, { exact: true }).first()).toBeVisible();
    }
    // Gross less each deduction is the net pay.
    const [gross, paye, nis, health, other, net] = (await totals.locator("dd[data-figure]").allInnerTexts()).map((text) => Math.round(Number(text.replace(/[^0-9.-]/g, "")) * 100));
    expect(gross! - paye! - nis! - health! - other!).toBe(net);
    await expect(page.getByTestId("pay-run-problems")).toBeVisible();
    // The next step is above the problems and the totals.
    const next = page.getByTestId("pay-run-next-step");
    await expect(next).toContainText(/Next step · \d of 7|Closed/);
    expect((await next.boundingBox())!.y).toBeLessThan((await totals.boundingBox())!.y);
    expect(await noSideways(page)).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/payroll-screens-run-${name}.png`, fullPage: true });

    await page.goto("/payroll");
    const states = page.getByRole("navigation", { name: "Show by readiness" });
    await expect(states.locator("[data-count]")).toHaveCount(3, { timeout: 30_000 });
    const counts = (await states.locator("[data-count]").allInnerTexts()).map(Number);
    const everyone = Number(/\d+$/.exec((await page.getByRole("navigation", { name: "Show by group" }).getByRole("link", { name: /^Everyone/ }).innerText()).trim())![0]);
    expect(counts[0]! + counts[1]! + counts[2]!, "everyone is in one of the three").toBe(everyone);
    expect(await noSideways(page)).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/payroll-screens-readiness-${name}.png`, fullPage: true });
    await states.getByRole("link", { name: /^To check/ }).click();
    await expect(page).toHaveURL(/view=check/);
    await expect(page.getByTestId("readiness-group-ready")).toHaveCount(0);
    // Each problem opens to its people; pressing the figure again shows everyone.
    if (counts[1]! > 0) await expect(page.getByTestId("readiness-problems").getByRole("listitem").filter({ visible: true }).first()).toBeVisible();
    await states.getByRole("link", { name: /^To check/ }).click();
    await expect(page).not.toHaveURL(/view=/);

    await page.goto("/payroll/salaries");
    const groups = page.getByRole("navigation", { name: "Show by group" });
    await groups.getByRole("link", { name: /^Employees/ }).click();
    await expect(page).toHaveURL(/payeeGroup=EMPLOYEE/);
    await expect(groups.getByRole("link", { name: /^Employees/ })).toHaveAttribute("aria-current", "true");
    expect(await noSideways(page)).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/payroll-screens-salaries-${name}.png`, fullPage: true });
    // Each row's menu is there on both sizes.
    await expect(page.getByRole("button", { name: /^Actions for/ }).filter({ visible: true }).first()).toBeVisible();
    // Searching keeps the group.
    await page.getByRole("searchbox", { name: "Search" }).filter({ visible: true }).last().fill("zzzz");
    await expect(page.getByText("Nobody matches your search.")).toBeVisible();
    await expect(page).toHaveURL(/payeeGroup=EMPLOYEE/);
  });
}
