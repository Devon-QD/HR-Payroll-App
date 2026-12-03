import { expect, test, type Page } from "playwright/test";

/**
 * Draft → review on STAGING: a new person entered by one HR user waits for a
 * second; returning it sends it back with a note, the author reopens it
 * prefilled, and can discard it. (Approving and creating is covered for
 * assets in staging-board.spec.ts.)
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_PEOPLE_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !APPROVER || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const LAST = `Draftcheck${Date.now().toString(36)}`;

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("a new person goes to review instead of being created", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/people/employees/new");
  const form = page.getByTestId("employee-form");
  await form.locator('input[name="firstName"]').fill("E2E");
  await form.locator('input[name="lastName"]').fill(LAST);
  await form.locator('input[name="personalEmail"]').fill(`${LAST.toLowerCase()}@example.invalid`);
  await form.locator('input[name="hireDate"]').fill("2027-01-04");
  await form.getByRole("button", { name: "Submit for review" }).first().click();
  await page.waitForURL(/\/people\/drafts\?submitted=1/, { timeout: 30_000 });
  await expect(page.getByTestId("draft-submitted").first()).toBeVisible();
  const row = page.getByTestId("draft-row").filter({ hasText: LAST, visible: true }).first();
  await expect(row).toContainText("Waiting for someone else to approve.");
});

test("bulk receive also goes to review", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/assets/receive");
  const form = page.getByTestId("bulk-receive-form");
  await form.locator('input[name="manufacturer"]').fill("E2E");
  await form.locator('input[name="modelName"]').fill(`Bulk ${LAST}`);
  await form.locator('textarea[name="serialNumbers"]').fill(`${LAST}-1\n${LAST}-2`);
  await form.getByRole("button", { name: "Submit for review" }).first().click();
  await page.waitForURL(/\/assets\/drafts\?submitted=1/, { timeout: 30_000 });
  const row = page.getByTestId("draft-row").filter({ hasText: `Bulk ${LAST}`, visible: true }).first();
  await expect(row).toContainText("2 × E2E");
  await row.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByText("Draft discarded.")).toBeVisible();
});

test("a second HR person returns it with a note", async ({ page }) => {
  await signIn(page, APPROVER);
  await page.goto("/people/drafts");
  const row = page.getByTestId("draft-row").filter({ hasText: LAST, visible: true }).first();
  await expect(row).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/drafts-review.png`, fullPage: true });
  await row.getByRole("button", { name: "Return…" }).click();
  await row.getByLabel("What needs fixing").fill("E2E check: add the start date.");
  await row.getByRole("button", { name: "Return", exact: true }).click();
  await expect(page.getByText("Returned with your note.")).toBeVisible();
});

test("the author reopens it prefilled, then discards it", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/people/drafts");
  const row = page.getByTestId("draft-row").filter({ hasText: LAST, visible: true }).first();
  await expect(row).toContainText("E2E check: add the start date.");
  await row.getByText("Fix and resubmit").click();
  await page.waitForURL(/\/people\/employees\/new\?draft=/);
  await expect(page.getByTestId("employee-form").locator('input[name="lastName"]')).toHaveValue(LAST);
  await page.goto("/people/drafts");
  await page.getByTestId("draft-row").filter({ hasText: LAST, visible: true }).first().getByRole("button", { name: "Discard" }).click();
  await expect(page.getByText("Draft discarded.")).toBeVisible();
});
