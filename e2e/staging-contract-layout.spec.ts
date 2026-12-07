import { expect, test } from "playwright/test";

/**
 * Contract page card order (v0.71.0), on STAGING. Read-only.
 * First card (with the administrative references), Allowances, Leave
 * entitlement by year, Gratuity, then Lifecycle; no separate references card.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

test("contract cards: first card, allowances, leave, gratuity, then lifecycle", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  await page.goto("/contracts");
  await expect(page.getByRole("table", { name: "Contracts" }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  const hrefs = await page.locator('a[href*="/contracts/"]').evaluateAll((anchors) =>
    anchors
      .map((anchor) => (anchor.getAttribute("href") ?? "").split("?")[0])
      .filter((href) => /^\/people\/employees\/[^/]+\/contracts\/(?!appointments\/)[^/]+$/.test(href)),
  );
  expect(hrefs.length).toBeGreaterThan(0);
  await page.goto(hrefs[0]);
  await expect(page.getByTestId("contract-lifecycle").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });

  const order = await page.evaluate(() =>
    [...document.querySelectorAll('[data-section], [id^="section-"], [data-testid="contract-lifecycle"]')]
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .map((el) => el.getAttribute("data-section") ?? el.id.replace(/^section-/, "") ?? "")
      .map((key) => (key === "" || key === "contract-lifecycle" ? "lifecycle" : key))
      .filter((key, i, all) => all.indexOf(key) === i),
  );
  expect(order).not.toContain("admin_refs");
  const wanted = ["allowances", "leave", "gratuity", "lifecycle"].filter((key) => order.includes(key));
  expect(wanted).toContain("lifecycle");
  // The first card comes first; the rest keep the owner's order.
  expect(["contract", "appointment", "employment"]).toContain(order[0]);
  const positions = wanted.map((key) => order.indexOf(key));
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
  expect(order.indexOf("lifecycle")).toBe(Math.max(...positions));
});
