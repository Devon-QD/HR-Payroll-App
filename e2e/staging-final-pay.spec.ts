import { expect, test, type Page } from "playwright/test";

/**
 * Final pay for a leaver, on STAGING, from deciding to paid and undone again.
 * run-e2e.sh opens one exit for a day in the first month with no pay run, with
 * a staff loan of 3,200.00, and checks the database between the phases.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_PAYROLL_APPROVER_EMAIL ?? "";
const LEAVER = process.env.E2E_FINAL_PAY_EMAIL ?? "";
const EMPLOYEE_ID = process.env.E2E_FINAL_PAY_EMPLOYEE ?? "";
const CASE_ID = process.env.E2E_FINAL_PAY_CASE ?? "";
const MONTH = process.env.E2E_FINAL_PAY_MONTH ?? "";
const RUN = process.env.E2E_FINAL_PAY_RUN ?? "";
const PHASE = process.env.E2E_FINAL_PAY_PHASE ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const PAGE = `/payroll/final-pay/${CASE_ID}`;
const SETTLE = { timeout: 45_000 };

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !APPROVER || !PASSWORD || !CASE_ID, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 20_000, navigationTimeout: 45_000 });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/final-pay-${name}.png`, fullPage: true });
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

const total = (page: Page) => page.getByTestId("final-pay-total");
const amounts = (page: Page) => page.getByTestId("final-pay-amounts");

async function phone(browser: import("playwright/test").Browser, email: string) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await signIn(page, email);
  return page;
}

test("decide, send, send back, approve", async ({ page, browser }) => {
  test.skip(PHASE !== "decide", "another phase");
  test.setTimeout(300_000);
  await signIn(page, ADMIN);

  // The leaving page says what is left, with no amount, and the task has no note to type.
  await page.goto(`/people/employees/${EMPLOYEE_ID}/lifecycle`);
  const card = page.getByTestId("final-pay-card");
  await expect(card).toContainText("Payroll has 2 things to decide: gratuity and the staff loan.");
  await expect(card).not.toContainText(/\d\.\d\d/);
  const task = page.getByTestId("lifecycle-task").filter({ hasText: "Closes by itself when the pay run is posted" });
  await expect(task).toBeVisible();
  await expect(task.getByRole("button", { name: "Mark done" })).toHaveCount(0);
  await shot(page, "1-leaving");
  await card.getByRole("button", { name: "Open final pay" }).click();
  await page.waitForURL((url) => url.pathname === PAGE);

  // Nothing can be sent until both are chosen.
  const send = page.getByRole("button", { name: "Send for approval" });
  await expect(page.getByRole("heading", { name: "2 things to decide" })).toBeVisible();
  await expect(send).toBeDisabled();
  await expect(total(page)).toContainText("So far, TTD");
  await expect(amounts(page).getByText("Not chosen yet")).toHaveCount(2);
  await shot(page, "2-to-decide");

  await page.getByRole("group", { name: "Gratuity" }).getByRole("button", { name: /For time worked/ }).click();
  await expect(page.getByRole("heading", { name: "1 thing to decide" })).toBeVisible(SETTLE);
  const loan = page.getByRole("group", { name: "Staff loan" });
  await loan.getByRole("button", { name: /Take the usual amount/ }).click();
  await expect(page.getByRole("heading", { name: "Everything is decided" })).toBeVisible(SETTLE);
  await expect(amounts(page).getByRole("row", { name: /Staff loan/ })).toContainText("400.00");

  // Taking all of it needs what was agreed.
  await loan.getByRole("button", { name: /Take all of it/ }).click();
  await expect(page.getByRole("heading", { name: "1 thing to decide" })).toBeVisible(SETTLE);
  await expect(send).toBeDisabled();
  await page.getByLabel(/What was agreed with/).fill("Signed letter, 5 Jan");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Everything is decided" })).toBeVisible(SETTLE);
  await expect(amounts(page).getByRole("row", { name: /Staff loan/ })).toContainText("3,200.00");

  // A line by hand, added and taken off, then added again.
  const add = async () => {
    await page.getByRole("button", { name: "Add pay or a deduction" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("What it is for").fill("Thank you payment");
    await dialog.getByLabel("Amount, TTD").fill("250");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(amounts(page).getByRole("row", { name: /Thank you payment/ })).toContainText("250.00", SETTLE);
  };
  await add();
  await page.getByRole("button", { name: "Remove Thank you payment" }).click();
  await expect(amounts(page).getByText("Thank you payment")).toHaveCount(0, SETTLE);
  await add();
  await shot(page, "3-ready");
  await send.click();
  await expect(page.getByRole("heading", { name: "With another payroll person to approve" })).toBeVisible(SETTLE);
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add pay or a deduction" })).toHaveCount(0);
  await shot(page, "4-sent");

  // The approver, on a phone, from To do.
  const other = await phone(browser, APPROVER);
  await other.goto("/notifications?type=finalpay");
  await expect(other.getByText(/final pay/i).filter({ visible: true }).first()).toBeVisible();
  await other.goto(PAGE);
  await expect(other.getByTestId("final-pay-chosen")).toContainText("Take all of it");
  await expect(other.getByTestId("final-pay-chosen")).toContainText("Signed letter, 5 Jan");
  await expect(other.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  await noSideScroll(other);
  await shot(other, "5-approve-phone");
  await other.getByRole("button", { name: "Send back" }).click();
  await other.getByLabel("What should change").fill("Please confirm the letter is on file");
  await other.getByRole("dialog").getByRole("button", { name: "Send back" }).click();
  await expect(other.getByRole("dialog")).toHaveCount(0, SETTLE);
  await expect(other.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0, SETTLE);

  await page.reload();
  await expect(page.getByText("Please confirm the letter is on file")).toBeVisible();
  await send.click();
  await expect(page.getByRole("heading", { name: "With another payroll person to approve" })).toBeVisible(SETTLE);

  await other.reload();
  await other.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(other.getByTestId("final-pay-approved")).toBeVisible(SETTLE);
  await shot(other, "6-approved-phone");
  await other.getByRole("button", { name: "Undo approval" }).click();
  await expect(other.getByRole("button", { name: "Approve", exact: true })).toBeVisible(SETTLE);
  await other.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(other.getByTestId("final-pay-approved")).toBeVisible(SETTLE);
  await other.context().close();

  // The month's pay run picks it up by itself.
  await page.goto("/payroll/runs/new");
  await page.locator("#periodKey").fill(MONTH);
  await page.locator('input[name="payeeGroup"][value="EMPLOYEE"]').check({ force: true });
  await page.getByRole("button", { name: "Create draft run" }).first().click();
  await page.waitForURL((url) => /^\/payroll\/runs\/(?!new$)[^/]+/.test(url.pathname), { timeout: 90_000 });
  await page.goto(PAGE);
  await expect(page.getByTestId("final-pay-changed")).toHaveCount(0);
  await expect(page.getByTestId("final-pay-approved")).toBeVisible();
  await page.goto("/payroll/final-pay");
  await expect(page.getByRole("link", { name: /Final pay of/ }).first()).toBeAttached();
  await shot(page, "7-list");
});

test("the pay run pays it and the statement shows it", async ({ page, browser }) => {
  test.skip(PHASE !== "pay", "another phase");
  test.setTimeout(300_000);
  const second = await phone(browser, APPROVER);
  await second.setViewportSize({ width: 1440, height: 1000 });
  await second.goto(`/payroll/runs/${RUN}`);
  await second.getByRole("button", { name: "Approve paysheet" }).first().click();
  const dialog = second.getByRole("dialog");
  await dialog.locator("#approvalNote").fill("Final pay test on staging");
  await dialog.getByRole("button", { name: "Approve paysheet" }).click();
  await expect(second.getByText("Waiting for a second officer to post").first()).toBeVisible({ timeout: 90_000 });
  await second.context().close();

  await signIn(page, ADMIN);
  await page.goto(`/payroll/runs/${RUN}`);
  await page.getByRole("button", { name: "Post paysheet" }).first().click();
  const confirm = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await confirm.getByRole("button", { name: "Post paysheet" }).click();
  await expect(confirm).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByRole("button", { name: /Post paysheet|Posting…/ })).toHaveCount(0, { timeout: 90_000 });

  await page.goto(PAGE);
  await expect(total(page)).toContainText("Paid, TTD");
  await shot(page, "8-paid");
  await page.getByRole("button", { name: "Open statement" }).click();
  const statement = page.getByTestId("final-pay-statement");
  await expect(statement).toContainText("Staff loan, now fully paid");
  await expect(statement).toContainText("Thank you payment");
  await expect(statement).toContainText(/Your TD4 for \d{4} will be sent to you/);
  await shot(page, "9-statement");

  // Not theirs to see until payslips are released.
  if (LEAVER) {
    const own = await phone(browser, LEAVER);
    await own.goto("/me/payslips");
    await expect(own.getByText("Final pay statement")).toHaveCount(0);
    await own.goto(PAGE);
    await expect(own.getByTestId("final-pay-total")).toHaveCount(0);
    await own.context().close();
  }
});

test("the leaver sees their statement once released, and deleting the run puts everything back", async ({ page, browser }) => {
  test.skip(PHASE !== "undo", "another phase");
  test.setTimeout(240_000);
  if (LEAVER) {
    const own = await phone(browser, LEAVER);
    await own.goto("/me/payslips");
    await own.getByRole("button", { name: "Open statement" }).click();
    await expect(own.getByTestId("final-pay-statement")).toContainText("Before deductions");
    await noSideScroll(own);
    await shot(own, "10-statement-phone");
    await own.context().close();
  }
  await signIn(page, ADMIN);
  await page.goto(`/payroll/runs/${RUN}`);
  await page.getByRole("button", { name: "More pay run actions" }).first().click();
  await page.getByRole("menuitem", { name: "Delete pay run" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill((await dialog.locator("span.font-mono").first().innerText()).trim());
  await dialog.getByRole("button", { name: "Delete pay run" }).click();
  await page.waitForURL((url) => url.pathname === "/payroll/runs", { timeout: 90_000 });
  await page.goto(PAGE);
  await expect(page.getByTestId("final-pay-approved")).toBeVisible();
  await page.getByRole("button", { name: "Take it back to change" }).click();
  await expect(page.getByRole("heading", { name: "Everything is decided" })).toBeVisible(SETTLE);
});
