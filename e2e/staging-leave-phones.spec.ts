import { expect, test, type Page } from "playwright/test";

/**
 * Leave starts with what is waiting, then who is away, then every request
 * behind one filter row; on a phone Readiness, Stock and People have one
 * drop-down of pages. Reads only; changes nothing.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/leave-phones-${name}.png`, fullPage: true });
};
const shown = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

test("Leave: waiting, away, then all requests with filters that stick", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/leave");
  await expect(shown(page, "leave-waiting")).toBeVisible({ timeout: 30_000 });
  await expect(shown(page, "leave-away")).toBeVisible();
  const list = shown(page, "leave-all-requests");
  const rows = list.locator("tbody tr").filter({ visible: true });
  const all = await rows.count();
  expect(all).toBeGreaterThan(0);
  await shot(page, "leave");

  // A request number finds that one request, and the search stays after a reload.
  const number = /LR-\d+-\d+/.exec(await list.innerText())![0];
  const search = list.getByRole("searchbox", { name: "Search leave requests" });
  await search.fill(number);
  await expect(page).toHaveURL(new RegExp(`q=${number}`), { timeout: 20_000 });
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(number);
  await page.reload();
  await expect(search).toHaveValue(number);

  // Filters add up, and Clear removes them all.
  await list.getByLabel("Status", { exact: true }).selectOption("rejected");
  await expect(page).toHaveURL(/status=rejected/);
  await list.getByRole("button", { name: "Clear" }).click();
  await expect(page).toHaveURL(/\/people\/leave$/);
  await expect(rows).toHaveCount(all);

  // An old link with nonsense in it still opens the list.
  await page.goto("/people/leave?status=nonsense&year=soon&page=9999");
  await expect(rows.first()).toBeVisible();
  await page.goto("/people/leave?view=on-leave");
  await expect(page.getByRole("link", { name: "Back to Leave" }).filter({ visible: true })).toBeVisible();
});

test("phone: one drop-down of pages, and the lists start on the first screen", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true })).newPage();
  await signIn(page);
  for (const [path, label, name] of [
    ["/payroll", "Readiness", "readiness"],
    ["/assets/inventory", "All items", "stock"],
    ["/people", "Employees", "people"],
  ] as const) {
    await page.goto(path);
    const menu = shown(page, "phone-page-menu");
    await expect(menu.getByRole("button")).toContainText(label, { timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
    const first = page.locator("ul[role=list] > li").filter({ visible: true }).first();
    await expect(first).toBeVisible();
    // Readiness also has the year-end checklist from October to March, so it may start lower.
    if (name !== "readiness") expect((await first.boundingBox())!.y, `${path}: first row`).toBeLessThan(700);
    await shot(page, `phone-${name}`);
  }
  // The menu goes to the page chosen.
  await shown(page, "phone-page-menu").getByRole("button").click();
  await page.getByRole("menuitem", { name: "Contracts" }).click();
  await page.waitForURL((url) => url.pathname === "/contracts", { timeout: 30_000 });

  await page.goto("/assets/inventory");
  await page.getByRole("button", { name: /^Filters/ }).filter({ visible: true }).first().click();
  await expect(page.getByText("Supplies left", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  for (const [path, name] of [["/people/leave", "leave"], ["/people/leave/calendar", "whos-out"]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
    if (name === "whos-out") {
      // The button that chooses what shows sits under the other choices, not on top of them.
      const kinds = (await shown(page, "calendar-kinds").boundingBox())!;
      const views = (await page.getByRole("link", { name: "Week", exact: true }).filter({ visible: true }).first().boundingBox())!;
      expect(kinds.y, "nothing runs under the button").toBeGreaterThanOrEqual(views.y + views.height);
    }
    await shot(page, `phone-${name}`);
  }
  await page.context().close();
});

test("on a computer the phone drop-down is not shown", async ({ page }) => {
  await signIn(page);
  await page.goto("/people");
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(shown(page, "phone-page-menu")).toHaveCount(0);
});
