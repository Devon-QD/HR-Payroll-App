import { expect, test, type Page } from "playwright/test";

/**
 * Policy sources and draft templates, on STAGING (Leave Policy Studio, step 6).
 * What it adds is deleted again.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const CIRCULAR = "Revised Guidelines for Contract Employment";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, actionTimeout: 30_000, viewport: { width: 1440, height: 900 } });
test.setTimeout(240_000);

const picture = (page: Page, name: string) => page.screenshot({ path: `/out/sources-${name}.png`, fullPage: true });
const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "no sideways scroll").toBeLessThanOrEqual(0);

test("HR lists the documents behind leave rules, and a template can't start until they are checked", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });

  await page.goto("/people/leave/sources");
  const list = page.getByTestId("policy-source-list");
  const startingList = page.getByRole("button", { name: "Add the Trinidad and Tobago starting list" });
  // Staging is a copy of production, which may hold the whole list already.
  await expect(startingList.or(list).first()).toBeVisible({ timeout: SETTLE });
  if (await startingList.isVisible()) await startingList.click();
  await expect(list).toContainText(CIRCULAR, { timeout: SETTLE });
  await picture(page, "list");

  // A document of our own: added, linked to a rule, checked, opened.
  const form = page.getByTestId("policy-source-form");
  await form.getByLabel("Title").fill("Browser test memo");
  await form.getByLabel(/^Document/).setInputFiles({ name: "memo.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });
  await form.getByRole("button", { name: "Add source" }).click();
  await expect(page).toHaveURL(/\/people\/leave\/sources\/[^/]+$/, { timeout: SETTLE });
  const memo = page.url();
  const uses = page.getByTestId("policy-source-uses");
  await uses.getByLabel("Rule that relies on it").selectOption({ index: 1 });
  await uses.getByRole("button", { name: "Link", exact: true }).click();
  await expect(uses.getByRole("listitem")).toHaveCount(1, { timeout: SETTLE });
  const box = page.getByTestId("policy-source-status");
  await expect(box.getByRole("button", { name: "Mark as checked" })).toBeDisabled();
  await box.getByLabel(/^I have read the document/).check();
  await box.getByRole("button", { name: "Mark as checked" }).click();
  await expect(box).toContainText("Marked by", { timeout: SETTLE });
  const file = await page.request.get(`${memo}/file`);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toContain("application/pdf");
  await picture(page, "one");
  await page.setViewportSize({ width: 390, height: 844 });
  await noSideways(page);
  await picture(page, "phone");

  // The template: a draft that names its source and can't be activated yet.
  await page.goto("/people/leave/profiles");
  await noSideways(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const template = page.getByTestId("profile-template-form");
  // A template already used isn't offered again: production has the contract one. Then start one without numbers.
  await expect(template.getByRole("combobox")).toBeVisible({ timeout: SETTLE });
  const contractFree = (await template.locator('option[value="contract"]').count()) > 0;
  await template.getByRole("combobox").selectOption(contractFree ? "contract" : "civil-service");
  await template.getByRole("button", { name: "Start a draft" }).click();
  await expect(page).toHaveURL(/\/people\/leave\/profiles\/[^/]+$/, { timeout: SETTLE });
  const draft = page.getByTestId("employment-profile-draft");
  await expect(draft).toBeVisible({ timeout: SETTLE });
  if (contractFree) {
    await expect(page.getByTestId("profile-unchecked-sources")).toContainText(CIRCULAR, { timeout: SETTLE });
    await expect(draft.getByLabel(/where the number comes from$/).first()).not.toHaveValue("");
  }
  await expect(draft.getByRole("button", { name: /^Activate version/ })).toBeDisabled();
  await picture(page, "template");
  await page.setViewportSize({ width: 390, height: 844 });
  await noSideways(page);
  await picture(page, "template-phone");
  await page.setViewportSize({ width: 1440, height: 900 });

  // Put it back.
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/\/people\/leave\/profiles$/, { timeout: SETTLE });
  await page.goto(memo);
  await uses.getByRole("button", { name: /^Remove / }).click();
  await box.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/\/people\/leave\/sources$/, { timeout: SETTLE });
  await expect(list).not.toContainText("Browser test memo");
  expect(errors).toEqual([]);
});
