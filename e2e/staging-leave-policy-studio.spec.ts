import { expect, test, type Page } from "playwright/test";

/** The Leave Policy Studio on STAGING (step 9): its sections, search, links, phone width and who may open it. It changes nothing. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const SECTIONS = ["profiles", "catalogue", "entitlements", "rules", "documentation", "approvals", "payroll", "history"];

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, actionTimeout: 30_000, viewport: { width: 1440, height: 900 } });
test.setTimeout(300_000);

const picture = async (page: Page, name: string) => {
  // The next section may still be loading over the last one.
  await expect(page.locator("[data-slot=skeleton], .animate-pulse")).toHaveCount(0, { timeout: SETTLE });
  await page.screenshot({ path: `/out/studio-${name}.png`, fullPage: true });
};

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

test("every section opens, fits a phone, and leads to settings that exist", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, ADMIN);
  const targets = new Set<string>();
  for (const key of SECTIONS) {
    await page.goto(`/people/leave/studio?section=${key}`);
    const section = page.getByTestId("leave-policy-studio-section");
    await expect(section).toHaveAttribute("data-section", key, { timeout: SETTLE });
    await expect(page.getByTestId("leave-policy-studio-nav").locator('[aria-current="page"]')).toHaveCount(1);
    for (const link of await section.locator("a[href]").all()) targets.add((await link.getAttribute("href"))!);
    await picture(page, key);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${key} fits a phone`).toBeLessThanOrEqual(0);
    if (key === "catalogue") await picture(page, "phone");
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  expect(targets.size).toBeGreaterThan(8);
  for (const target of targets) expect((await page.request.get(target)).status(), target).toBe(200);

  await page.goto("/people/leave/studio?section=catalogue");
  const list = page.getByTestId("leave-policy-studio-list");
  const all = await list.getByRole("listitem").count();
  await page.getByRole("searchbox", { name: "Search leave catalogue" }).fill("sick");
  await expect.poll(() => list.getByRole("listitem").count()).toBeLessThan(all);
  await list.getByRole("link").first().click();
  await page.waitForURL(/\/people\/leave\/types\/[a-z0-9]{10,}$/, { timeout: SETTLE });

  await page.goto("/settings");
  await expect(page.locator('a[href="/people/leave/studio"]').first()).toBeAttached({ timeout: SETTLE });
  await expect(page.locator('a[href="/people/leave/types"]').first()).toBeAttached();
  expect(errors).toEqual([]);
});

test("the studio is readable in dark mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await signIn(page, ADMIN);
  await page.goto("/people/leave/studio?section=payroll");
  await expect(page.getByTestId("leave-policy-studio-list")).toBeVisible({ timeout: SETTLE });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  // Colours fade to the new mode: take the picture once they have settled.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => null))));
  await picture(page, "dark");
});

test("an employee can't open the studio by its address", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  await page.goto("/people/leave/studio?section=history");
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("leave-policy-studio-section")).toHaveCount(0);
});
