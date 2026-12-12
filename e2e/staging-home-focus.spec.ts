import { expect, test, type Page } from "playwright/test";

/**
 * Home's Needs you card on STAGING (read-only):
 *  - one item in focus, at most five in the queue, the same height throughout
 *  - Later and the queue change what is in focus without closing anything
 *  - opening an item and coming back leaves it in the list
 *  - Reduce motion stops the slide; nothing overflows on a phone
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD,
  "staging only",
);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

const card = (page: Page) => page.getByTestId("needs-you-focus").filter({ visible: true });
const title = (page: Page) => card(page).locator(".nx-focus-title");

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-focus-${name}.png`, fullPage: true });
}

test("Home shows one decision at a time and nothing closes by looking at it", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  const queue = card(page).locator(".nx-focus-next");
  expect(await queue.count(), "staging has at least two things waiting").toBeGreaterThan(0);
  expect(await queue.count()).toBeLessThanOrEqual(5);
  const height = (await card(page).boundingBox())!.height;
  expect(height).toBeLessThan(420);
  // No broken photos, and the number tiles share one row.
  const broken = await page.locator("main .nx-person-avatar img").evaluateAll((imgs) =>
    (imgs as HTMLImageElement[]).filter((img) => img.complete && img.naturalWidth === 0).length,
  );
  expect(broken).toBe(0);
  const tileTops = await page.locator(".nx-spot-tile").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tileTops).size).toBeLessThanOrEqual(1);
  const actionTops = await page.locator(".nx-home-actions > li").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(actionTops).size).toBeLessThanOrEqual(1);
  await page.waitForTimeout(400);
  await shot(page, "desktop");

  const first = await title(page).innerText();
  const seeAll = await card(page).getByRole("link", { name: /See all/ }).innerText();
  await card(page).getByRole("button", { name: "Later" }).click();
  await expect(title(page)).not.toHaveText(first);
  expect((await card(page).boundingBox())!.height).toBe(height);

  const picked = (await queue.first().locator(".truncate").innerText()).trim();
  await queue.first().click();
  await expect(title(page)).toHaveText(picked);

  // Open the item in focus, come back: it is still waiting.
  await page.reload();
  await expect(title(page)).toHaveText(first);
  await card(page).locator(".nx-focus-stage a").click();
  await page.waitForURL((url) => url.pathname !== "/");
  await page.goto("/");
  await expect(title(page)).toHaveText(first);
  await expect(card(page).getByRole("link", { name: /See all/ })).toHaveText(seeAll);

  const comingUp = page.getByTestId("dashboard-coming-up");
  if (await comingUp.count()) {
    expect((await comingUp.boundingBox())!.height).toBe(height);
    await comingUp.getByRole("link", { name: "Open calendar" }).click();
    await page.waitForURL("**/people/leave/calendar");
    await page.goto("/");
  }

  await page.evaluate(() => document.documentElement.setAttribute("data-reduce-motion", ""));
  expect(
    await card(page).locator(".nx-focus-item").evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");

  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(0);
  await shot(page, "phone");
});
