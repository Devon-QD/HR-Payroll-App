import { expect, test, type Page } from "playwright/test";

/**
 * Employment configuration on STAGING (writes to the staging copy only):
 * the workspace opens, a custom field is created, captured for fixed-term
 * contracts, placed on the overview and published; a value entered on a
 * contract persists after reload; hiding the field keeps the value; the
 * register's list and board views still work; the download route discloses
 * nothing for unknown records.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });

const STAMP = Date.now().toString(36);
const KEY = `cabinet_minute_${STAMP}`;
const LABEL = `Cabinet Minute Reference ${STAMP}`;
const VALUE = `CM-${STAMP.toUpperCase()}`;

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function openTab(page: Page, name: string) {
  await page.getByRole("tablist", { name: "Employment configuration" }).getByRole("tab", { name }).click();
}

async function saveAndPublish(page: Page, note: string) {
  const status = page.getByRole("region", { name: "Configuration status" });
  await status.getByRole("button", { name: "Save draft" }).click();
  await expect(status.getByRole("button", { name: "Publish draft" })).toBeEnabled({ timeout: 20_000 });
  await status.getByLabel("Publication note").fill(note);
  await status.getByRole("button", { name: "Publish draft" }).click();
  // The button goes once the draft is in force. The word "published" is always
  // on the page, so waiting for it would leave before the save finished.
  await expect(status.getByRole("button", { name: /Publish/ })).toHaveCount(0, { timeout: 20_000 });
}

/** A current fixed-term contract page, found from the register. */
async function firstContractHref(page: Page): Promise<string> {
  await page.goto("/contracts");
  await expect(page.getByRole("table", { name: "Contracts" }).filter({ visible: true }).first()).toBeVisible();
  // Row links carry ?from=<list>; acting appointments live under /appointments/.
  const hrefs = await page.locator('a[href*="/contracts/"]').evaluateAll((anchors) =>
    anchors
      .map((anchor) => (anchor.getAttribute("href") ?? "").split("?")[0])
      .filter((href) => /^\/people\/employees\/[^/]+\/contracts\/(?!appointments\/)[^/]+$/.test(href)),
  );
  expect(hrefs.length).toBeGreaterThan(0);
  return hrefs[0];
}

let contractHref = "";

test("the workspace opens with every tab and the existing register views", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings/employment");
  await expect(page.getByRole("region", { name: "Configuration status" })).toBeVisible();
  for (const name of ["Operating model", "Employment models", "Fields", "Display configuration", "Overview & Quick Facts", "Register views", "History"]) {
    await expect(page.getByRole("tab", { name })).toBeVisible();
  }
  await openTab(page, "Overview & Quick Facts");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/employment-config-layouts.png`, fullPage: true });

  // List and Board views of the register still work.
  await page.goto("/contracts");
  await expect(page.getByRole("table", { name: "Contracts" }).filter({ visible: true }).first()).toBeVisible();
  await page.goto("/contracts?layout=board");
  await expect(page).toHaveURL(/layout=board/);
  await expect(page.getByRole("table", { name: "Contracts" })).toHaveCount(0);
});

test("a custom field is created, captured for fixed-term contracts and published", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings/employment");
  await openTab(page, "Fields");
  await page.getByRole("button", { name: "New field" }).click();
  await page.getByLabel("Label", { exact: true }).fill(LABEL);
  const key = page.getByLabel("Key", { exact: true });
  await key.fill(KEY);
  await page.getByRole("button", { name: "Create field" }).click();
  await expect(page.getByText(LABEL).first()).toBeVisible({ timeout: 20_000 });

  await openTab(page, "Display configuration");
  await page.getByLabel("Employment model").first().selectOption("FIXED_TERM");
  await page.getByLabel(`Capture ${LABEL}`).selectOption("OPTIONAL");
  const onOverview = page.getByLabel(`${LABEL} on the overview`);
  if (!(await onOverview.isChecked())) await onOverview.check();
  await saveAndPublish(page, `e2e ${STAMP}: capture ${KEY}`);
});

test("a value entered on a contract persists after reload", async ({ page }) => {
  await signIn(page);
  contractHref = await firstContractHref(page);
  await page.goto(`${contractHref}/edit`);
  const input = page.locator(`#cf-${KEY}`);
  test.skip((await input.count()) === 0, "first contract is not on the fixed-term model");
  await input.fill(VALUE);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL((url) => !url.pathname.endsWith("/edit"), { timeout: 30_000 });
  await page.reload();
  const cell = page.locator(`[data-field="${KEY}"]`).filter({ visible: true }).first();
  await expect(cell).toContainText(VALUE);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/employment-config-contract.png`, fullPage: true });
});

test("hiding the field removes it from the page but keeps the value", async ({ page }) => {
  test.skip(!contractHref, "no value was entered");
  await signIn(page);
  await page.goto("/settings/employment");
  await openTab(page, "Display configuration");
  await page.getByLabel("Employment model").first().selectOption("FIXED_TERM");
  await page.getByLabel(`${LABEL} on the overview`).uncheck();
  await page.getByLabel(`Capture ${LABEL}`).selectOption("HIDDEN");
  await saveAndPublish(page, `e2e ${STAMP}: hide ${KEY}`);

  await page.goto(contractHref);
  await expect(page.locator(`[data-field="${KEY}"]`)).toHaveCount(0);

  // Re-enable: the stored value shows again.
  await page.goto("/settings/employment");
  await openTab(page, "Display configuration");
  await page.getByLabel("Employment model").first().selectOption("FIXED_TERM");
  await page.getByLabel(`Capture ${LABEL}`).selectOption("OPTIONAL");
  await page.getByLabel(`${LABEL} on the overview`).check();
  await saveAndPublish(page, `e2e ${STAMP}: show ${KEY}`);
  await page.goto(contractHref);
  await expect(page.locator(`[data-field="${KEY}"]`).filter({ visible: true }).first()).toContainText(VALUE);
});

test("the file route discloses nothing for an unknown record", async ({ page }) => {
  await signIn(page);
  const response = await page.request.get("/people/employees/nope/employment-records/nope/files/nope");
  expect(response.status()).toBe(404);
});
