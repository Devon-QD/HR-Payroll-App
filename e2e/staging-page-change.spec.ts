import { expect, test } from "playwright/test";

/**
 * A page change fades in lightly without holding the new page back. A browser
 * View Transition did hold it: React waits for a running one to end before it
 * shows the finished page. Reads only.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

test("a page change fades without holding the page back", async ({ page }) => {
  await page.addInitScript(() => {
    const seen = { held: 0, fades: 0 };
    Object.assign(window, { __seen: seen });
    const start = document.startViewTransition?.bind(document);
    if (start) document.startViewTransition = (...args) => ((seen.held += 1), start(...args));
    document.addEventListener("animationstart", (event) => {
      if (event.animationName === "nx-page-fade-in") seen.fades += 1;
    });
  });
  const seen = () => page.evaluate(() => (window as unknown as { __seen: { held: number; fades: number } }).__seen);

  await page.goto("/login");
  await page.locator('input:not([type="password"]):not([type="hidden"]):not([type="checkbox"])').first().fill(ADMIN);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  // A full load does not fade.
  await page.goto("/assets/count");
  await expect(page.getByRole("heading", { level: 1, name: "Counts" })).toBeVisible({ timeout: 15_000 });
  expect(await seen()).toEqual({ held: 0, fades: 0 });

  const menu = page.getByTestId("context-dock");
  await menu.getByRole("link", { name: /^Activity/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Activity" })).toBeVisible({ timeout: 15_000 });
  await expect.poll(async () => (await seen()).fades).toBe(1);
  await menu.getByRole("link", { name: /^Setup/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Setup" })).toBeVisible({ timeout: 15_000 });
  await expect.poll(seen).toEqual({ held: 0, fades: 2 });
});
