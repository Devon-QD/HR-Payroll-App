import { writeFileSync } from "node:fs";

import { expect, test, type Page } from "playwright/test";

/**
 * Board numbering and deleting a person added in error, on STAGING
 * (owner request, 4 Dec 2026):
 * - HR adds a staff member: they get the next staff number (E2E_NEXT_STAFF_NUMBER),
 *   not one after the Board's numbers;
 * - HR adds a Board member: they get the next BRD number (checked in the
 *   database by run-e2e.sh, since Board numbers are never shown);
 * - HR deletes both (no pay history) with a reason: they disappear from the
 *   directory and their records are gone;
 * - someone with a posted payslip can't be deleted (E2E_PAID_EMPLOYEE_ID).
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_PEOPLE_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const NEXT_STAFF = process.env.E2E_NEXT_STAFF_NUMBER ?? "";
const PAID_EMPLOYEE = process.env.E2E_PAID_EMPLOYEE_ID ?? "";
const OUT = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !APPROVER || !PASSWORD || !NEXT_STAFF,
  "staging only",
);
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const STAMP = Date.now().toString(36);
const STAFF_LAST = `Staffdel${STAMP}`;
const BOARD_LAST = `Boarddel${STAMP}`;
let staffPath = "";
let boardId = "";

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

async function enterPerson(page: Page, last: string, board: boolean) {
  await page.goto(board ? "/people/employees/new?category=BOARD" : "/people/employees/new");
  const form = page.getByTestId("employee-form");
  await form.locator('input[name="firstName"]').fill("E2E");
  await form.locator('input[name="lastName"]').fill(last);
  await form.locator('input[name="hireDate"]').fill("2027-01-04");
  await form.getByRole("button", { name: "Submit for review" }).first().click();
  await page.waitForURL(/\/people\/drafts\?submitted=1/, { timeout: SETTLE });
}

async function approve(page: Page, last: string) {
  await page.goto("/people/drafts");
  const row = page.getByTestId("draft-row").filter({ hasText: last, visible: true }).first();
  await row.getByRole("button", { name: "Approve and create" }).click();
}

async function deleteFromRecord(page: Page, reason: string) {
  const panel = page.getByTestId("person-delete-panel").filter({ visible: true }).first();
  await expect(panel).toBeVisible({ timeout: SETTLE });
  await panel.getByTestId("delete-person").click();
  const form = panel.getByTestId("delete-person-form");
  await form.locator('textarea[name="reason"]').fill(reason);
  await form.getByRole("button", { name: "Delete person" }).click();
}

test("HR enters a staff member and a Board member", async ({ page }) => {
  await signIn(page, ADMIN);
  await enterPerson(page, STAFF_LAST, false);
  await enterPerson(page, BOARD_LAST, true);
});

test("approved, the staff member gets the next staff number", async ({ page }) => {
  await signIn(page, APPROVER);
  await approve(page, STAFF_LAST);
  await page.waitForURL(/\/people\/employees\/[^/?#]+$/, { timeout: SETTLE });
  staffPath = new URL(page.url()).pathname;

  // Approving a Board member opens their new engagement (contract) form.
  await approve(page, BOARD_LAST);
  await page.waitForURL(/\/(?:people\/employees|payroll\/board)\/[^/?#]+/, { timeout: SETTLE });
  boardId = /\/(?:people\/employees|payroll\/board)\/([^/?#]+)/.exec(new URL(page.url()).pathname)?.[1] ?? "";
  expect(boardId).not.toBe("");
  if (OUT) writeFileSync(`${OUT}/person-delete-ids.txt`, `${staffPath.split("/").pop()}\n${boardId}\n`);

  // The delete prompt names the staff number (it is not shown for Board members).
  await page.goto(staffPath);
  await page.getByTestId("person-delete-panel").filter({ visible: true }).first().getByTestId("delete-person").click();
  // A plain staff number (no BRD- prefix), at least the next one when the run
  // started: other specs may add staff first. run-e2e.sh checks in the
  // database that it is exactly one more than the highest staff number before it.
  const prompt = (await page.getByTestId("delete-person-form").filter({ visible: true }).first().textContent()) ?? "";
  const got = prompt.match(new RegExp(`Why delete E2E ${STAFF_LAST} \\((\\d+)\\)\\?`))?.[1];
  expect(got, prompt).toBeTruthy();
  expect(Number(got)).toBeGreaterThanOrEqual(Number(NEXT_STAFF));
});

test("HR deletes the staff member added in error; they are gone everywhere", async ({ page }) => {
  expect(staffPath).not.toBe("");
  await signIn(page, ADMIN);
  await page.goto(staffPath);
  if (OUT) await page.screenshot({ path: `${OUT}/person-delete-panel.png`, fullPage: true });
  await deleteFromRecord(page, "Added in error (staging test)");
  await page.waitForURL((url) => url.pathname === "/people", { timeout: SETTLE });

  // The record is gone (the not-found page streams with HTTP 200).
  await page.goto(staffPath);
  await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
  await page.goto(`/people?query=${encodeURIComponent(STAFF_LAST)}`);
  await expect(page.getByRole("row").filter({ hasText: STAFF_LAST })).toHaveCount(0);
});

test("HR deletes the Board member added in error", async ({ page }) => {
  expect(boardId).not.toBe("");
  await signIn(page, ADMIN);
  await page.goto(`/payroll/board/${boardId}`);
  await expect(page.getByTestId("delete-person").filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });
  await page.getByTestId("delete-person").filter({ visible: true }).first().click();
  // No Board number in the prompt.
  await expect(page.getByTestId("delete-person-form").filter({ visible: true }).first()).toContainText(`Why delete E2E ${BOARD_LAST}?`);
  await page.getByTestId("delete-person-form").filter({ visible: true }).first().locator('textarea[name="reason"]').fill("Added in error (staging test)");
  await page.getByTestId("delete-person-form").filter({ visible: true }).first().getByRole("button", { name: "Delete person" }).click();
  await page.waitForURL((url) => url.pathname === "/payroll/board", { timeout: SETTLE });
  await expect(page.getByText(BOARD_LAST)).toHaveCount(0);
  await page.goto(`/payroll/board/${boardId}`);
  await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
});

test("someone with a posted payslip can't be deleted", async ({ page }) => {
  test.skip(!PAID_EMPLOYEE, "no paid employee on staging");
  await signIn(page, ADMIN);
  await page.goto(`/people/employees/${PAID_EMPLOYEE}`);
  const panel = page.getByTestId("person-delete-panel").filter({ visible: true }).first();
  await expect(panel).toBeVisible({ timeout: SETTLE });
  await expect(panel.getByTestId("person-delete-blocked")).toContainText("posted pay run");
  await expect(panel.getByTestId("delete-person")).toHaveCount(0);
});
