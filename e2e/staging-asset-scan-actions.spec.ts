import { expect, test } from "playwright/test";

/** After a scan on STAGING: move it, give it out and take it back, all without leaving the page. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });

test("scan, move, give out and take back on one page", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/assets?status=AVAILABLE");
  const row = page.locator('a[href^="/assets?"][href*="asset="]').first();
  const id = new URL((await row.getAttribute("href"))!, page.url()).searchParams.get("asset");
  await page.goto(`/assets/${id}/label/print`);
  const number = (await page.locator("body").innerText()).match(/AST-\d+/)?.[0];
  test.skip(!number, "no asset number on the label");

  // The address on every printed label opens the item in All items.
  await page.goto(`/assets/by-tag?q=${number}`);
  await expect(page).toHaveURL(new RegExp(`/assets\\?query=${number}`));
  const actions = page.getByTestId("asset-actions").filter({ visible: true });
  await expect(actions.getByRole("button", { name: "Give out" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/scan-actions-phone.png` });

  const dialog = page.getByRole("dialog");
  await actions.getByRole("button", { name: "Move" }).click();
  await dialog.getByTestId("asset-move-place").selectOption({ index: 1 });
  await dialog.getByRole("button", { name: "Move" }).click();
  await expect(page.getByText(new RegExp(`${number} moved to`))).toBeVisible({ timeout: 20_000 });
  await expect(dialog).toHaveCount(0);

  await actions.getByRole("button", { name: "Give out" }).click();
  const people = dialog.getByTestId("asset-assignee-select");
  await expect(people.locator("option[value]:not([value=''])").first()).toBeAttached({ timeout: 15_000 });
  await people.selectOption({ index: 1 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/give-out-phone.png` });
  await dialog.getByRole("button", { name: "Give out" }).click();
  await expect(actions.getByRole("button", { name: "Take back" })).toBeVisible({ timeout: 20_000 });
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/assets\?/);

  await actions.getByRole("button", { name: "Take back" }).click();
  await dialog.getByRole("button", { name: "Take back" }).click();
  await expect(actions.getByRole("button", { name: "Give out" })).toBeVisible({ timeout: 20_000 });
});
