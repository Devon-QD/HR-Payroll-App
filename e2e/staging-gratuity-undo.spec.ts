import { expect, test, type Page } from "playwright/test";

/**
 * Undoing a gratuity approval on STAGING: approve, undo with a reason, work
 * out again, approve again, take it off a draft pay run, and be refused while
 * it is on an approved one. run-e2e.sh prepares the two contracts and runs.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const FREE = process.env.E2E_UNDO_FREE_PATH ?? "";
const HELD = process.env.E2E_UNDO_HELD_PATH ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD || !FREE || !HELD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gratuity-undo-${name}.png` });
}

/** The row for a contract on the unpaid list, in the year it ends. */
async function listRow(page: Page, path: string) {
  await page.goto(`${path}?tab=gratuity`);
  const queue = await page.getByRole("link", { name: "Open gratuity queue" }).getAttribute("href");
  await page.goto(queue!);
  return page.getByRole("row").filter({ has: page.locator(`a[href="${path}"]`) });
}

test("an approval given by mistake can be undone, worked out again and approved again", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page);
  await page.goto(`${FREE}?tab=gratuity`);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const history = page.getByTestId("gratuity-approvals");

  await button("Save settlement").click();
  await button("Approve").click();
  await expect(button("Undo approval")).toBeVisible();
  await expect(button("Recalculate")).toHaveCount(0);
  await expect(history).toContainText(/Approved by .+ · /);

  // A reason is needed, and the window says what will happen.
  await button("Undo approval").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("It must be approved again before it can be paid.");
  await dialog.getByRole("button", { name: "Undo approval" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Say briefly why");
  await dialog.getByLabel("Why are you undoing it?").fill("Approved before the salary was checked");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await shot(page, "window");
  await dialog.getByRole("button", { name: "Undo approval" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(history).toContainText(/Approval undone by .+ · /);
  await expect(history).toContainText("Reason: Approved before the salary was checked");
  await shot(page, "undone");

  await button("Recalculate").click();
  await expect(page.getByText(/Gratuity settlement (estimated|calculated)\./)).toBeVisible();
  await button("Approve").click();
  await expect(button("Undo approval")).toBeVisible();
  await expect(history).toContainText("Approval undone by");
  await expect(history.getByTestId("who-did-what")).toHaveCount(2);

  // From the list: on a draft pay run it comes off that run.
  const row = await listRow(page, FREE);
  await expect(row.getByRole("button", { name: "Recalc" })).toHaveCount(0);
  await row.locator('select[name="payRunId"]').selectOption("e2e-undo-draft");
  await row.getByRole("button", { name: "Schedule" }).click();
  await expect(row).toContainText("SCHEDULED");
  await shot(page, "list");
  await row.getByRole("button", { name: "Undo approval" }).click();
  await expect(dialog).toContainText("If its pay run is still a draft, it comes off that run too.");
  await dialog.getByLabel("Why are you undoing it?").fill("Wrong month");
  await dialog.getByRole("button", { name: "Undo approval" }).click();
  await expect(page.getByText(/The gratuity is off pay run E2E-UNDO-DRAFT\./)).toBeVisible();
  await expect(row.getByRole("button", { name: "Recalc" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Approve" })).toBeVisible();
  await page.goto("/payroll/runs/e2e-undo-draft");
  await expect(page.locator("main")).not.toContainText("Contract gratuity");

  // On the run again: leaving the person out says their gratuity is not paid,
  // and taking its line off frees it, still approved.
  const again = await listRow(page, FREE);
  await again.getByRole("button", { name: "Approve" }).click();
  await again.locator('select[name="payRunId"]').selectOption("e2e-undo-draft");
  await again.getByRole("button", { name: "Schedule" }).click();
  await expect(again).toContainText("SCHEDULED");

  await page.goto("/payroll/runs/e2e-undo-draft/payslips");
  const main = page.locator("main");
  const slip = main.locator('button[aria-controls^="payslip-row-"]').first();
  const open = async () => {
    if ((await slip.getAttribute("aria-expanded")) !== "true") await slip.click();
  };
  await open();
  await main.getByRole("button", { name: "Exclude", exact: true }).click();
  await expect(main).toContainText("Their gratuity is not paid while they are left out.");
  await main.getByLabel("Exclusion reason (required)").fill("Checking the amount");
  await shot(page, "leave-out");
  await main.getByRole("button", { name: "Confirm exclude" }).click();
  await expect(page.getByText(/excluded from this pay run\. Their gratuity is not paid while they are left out/)).toBeVisible();
  await expect(main.getByRole("heading", { name: "Excluded from this run" })).toBeVisible();
  await open();
  await expect(main).toContainText("it stays approved and waits for another pay run");
  await shot(page, "left-out");
  await main.getByRole("button", { name: "Re-include" }).click();
  await expect(main.getByRole("heading", { name: "Excluded from this run" })).toHaveCount(0);

  await open();
  await main.getByRole("button", { name: "Remove", exact: true }).first().click();
  const confirm = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(confirm).toContainText("The gratuity stays approved");
  await shot(page, "remove-line");
  await confirm.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByText(/Gratuity taken off this pay run, with any tax on it\. It is still approved/)).toBeVisible();
  await expect(main).not.toContainText("Contract gratuity");
  const freed = await listRow(page, FREE);
  await expect(freed).toContainText("APPROVED");
  await expect(freed.getByRole("button", { name: "Schedule" })).toBeVisible();
});

test("it is refused while the gratuity is on an approved pay run", async ({ page }) => {
  await signIn(page);
  const row = await listRow(page, HELD);
  await row.getByRole("button", { name: "Undo approval" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Why are you undoing it?").fill("Trying");
  await dialog.getByRole("button", { name: "Undo approval" }).click();
  await expect(dialog.getByRole("alert")).toContainText("E2E-UNDO-APPROVED, which is approved");
  await shot(page, "refused");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "refused-phone");
  await dialog.getByRole("button", { name: "Keep it approved" }).click();
  await page.reload();
  await expect(row).toContainText("SCHEDULED");
});
