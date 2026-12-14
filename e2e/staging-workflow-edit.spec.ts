import { expect, test } from "playwright/test";

/** Make, rename and delete a workflow on STAGING. Leaves no visible workflow behind. */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

test("a workflow can be made, renamed and deleted", async ({ page }) => {
  page.setDefaultTimeout(30_000);
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));

  const first = `Trial ${Date.now()}`, second = `${first} renamed`;
  // A click before the page is ready does nothing, so open the menu until it shows.
  const choose = async (name: string, item: string) => {
    const entry = page.getByRole("menuitem", { name: item, exact: true });
    await expect(async () => {
      if (!(await entry.isVisible())) await page.getByRole("button", { name: `Actions for ${name}`, exact: true }).click({ timeout: 2_000 });
      await expect(entry).toBeVisible({ timeout: 1_500 });
    }).toPass({ timeout: 20_000 });
    await entry.click();
  };
  const remove = async (name: string) => {
    await choose(name, "Delete");
    await page.getByRole("button", { name: "Delete workflow" }).click();
    await expect(page.getByRole("button", { name: `Actions for ${name}`, exact: true })).toHaveCount(0);
  };
  await page.goto("/governance/studio");
  await expect(page.getByRole("button", { name: "New workflow" }).first()).toBeVisible();
  // Left by a run that was interrupted.
  const left = page.getByRole("button", { name: /^Actions for Trial \d{13}/ });
  for (const label of await left.evaluateAll((all) => all.map((b) => b.getAttribute("aria-label")!))) await remove(label.replace("Actions for ", ""));
  await page.getByRole("button", { name: "New workflow" }).first().click();
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill(first);
  await page.getByRole("button", { name: "Create draft" }).click();
  await page.waitForURL(/studio\/[a-z0-9]{10,}/);
  await choose(first, "Edit details");
  await page.getByRole("dialog").getByLabel("Name", { exact: true }).fill(second);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: `Actions for ${second}`, exact: true })).toBeVisible();

  await page.goto("/governance/studio");
  await remove(second);
});
