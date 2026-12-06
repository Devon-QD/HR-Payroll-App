import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * TD4 phase C on STAGING: answer the start dates, generate draft
 * certificates, maker-checker approval by a second person, issue, the
 * employee's own TD4 page, and the employer's return record. Writes only
 * staging TD4 data.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const APPROVER = process.env.E2E_PAYROLL_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const SHOTS = process.env.E2E_SCREENSHOT_DIR ?? "/out";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD || !APPROVER, "staging only, with a payroll approver");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });

async function signIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[name="email"], input[type="email"], input[type="text"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
  return page;
}

async function count(page: Page, testId: string) {
  return Number((await page.getByTestId(testId).first().innerText()).trim());
}

test("admin makes the TD4 ready and generates drafts; they can't approve their own", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);

  // Employer details (staging test numbers) so nothing blocks filing.
  await page.goto("/payroll/settings/filing");
  await page.getByTestId("filing-bir").fill("9999990");
  await page.getByTestId("filing-paye").fill("PYE-12345678");
  await page.getByTestId("filing-address").fill("1 Test Street, Port of Spain");
  await page.getByTestId("employer-filing-form").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Employer filing details saved.").first()).toBeVisible({ timeout: SETTLE });

  // Answer every start-date question "No, new to us".
  await page.goto("/reports/payroll/td4?year=2026");
  await expect(page.getByTestId("td4-summary").first()).toBeVisible({ timeout: SETTLE });
  for (let i = 0; i < 40; i += 1) {
    const open = page.getByTestId("td4-start-question").filter({ hasText: "Needs an answer" }).first();
    if ((await open.count()) === 0) break;
    await open.getByTestId("td4-answer-no").click();
    await expect(page.getByText(/covers EdgeConnect pay only/).first()).toBeVisible({ timeout: SETTLE });
    await page.reload();
  }

  const rows = await page.getByTestId("td4-table").first().locator("tbody tr").count();
  await expect(page.getByTestId("td4-generate").first()).toBeEnabled({ timeout: SETTLE });
  await page.getByTestId("td4-generate").first().click();
  await expect(page.getByText(/Drafts: \d+ new/).first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  expect(await count(page, "td4-count-draft")).toBe(rows);

  await page.getByTestId("td4-approve").first().click();
  await expect(page.getByText(/someone else must approve it/).first()).toBeVisible({ timeout: SETTLE });
  console.log(`td4 certificates: ${rows} drafts generated`);
});

test("a payroll approver approves the drafts", async ({ browser }) => {
  const page = await signIn(browser, APPROVER);
  await page.goto("/reports/payroll/td4?year=2026");
  await expect(page.getByTestId("td4-certificates").first()).toBeVisible({ timeout: SETTLE });
  const drafts = await count(page, "td4-count-draft");
  await page.getByTestId("td4-approve").first().click();
  await expect(page.getByText(/Approved \d+ TD4 certificate/).first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  expect(await count(page, "td4-count-approved")).toBe(drafts);
});

test("admin issues them, records the return, and sees their own TD4", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/reports/payroll/td4?year=2026");
  const approved = await count(page, "td4-count-approved");
  await page.getByTestId("td4-issue").first().click();
  await expect(page.getByText(/Issued \d+ TD4 certificate/).first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  expect(await count(page, "td4-count-issued")).toBe(approved);

  // Employer's return record.
  await page.getByTestId("td4-filing-status").first().selectOption("SUBMITTED");
  await page.getByTestId("td4-filing-date").first().fill("2027-02-20");
  await page.getByTestId("td4-filing-reference").first().fill("E2E-ACK-1");
  await page.getByTestId("td4-filing-save").first().click();
  await expect(page.getByText("TD4 return record saved.").first()).toBeVisible({ timeout: SETTLE });
  await page.screenshot({ path: `${SHOTS}/td4-certificates.png`, fullPage: true }).catch(() => undefined);

  // The employee TD4 page shows the issued version; the type can't change now.
  await page.getByTestId("td4-employee-link").first().click();
  await expect(page.getByTestId("td4-certificate-history")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("td4-certificate-version").first()).toContainText("Issued");
  await expect(page.getByTestId("td4-type-form").locator("select")).toBeDisabled();

  // The admin is also a paid employee: their own TD4 is under My Profile → Pay → TD4.
  await page.goto("/me/td4");
  // Scope to the page itself: a page cross-fade can briefly leave a second copy.
  const myTd4 = page.getByRole("main").getByTestId("me-td4");
  await expect(myTd4).toBeVisible({ timeout: SETTLE });
  const mine = await myTd4.getByTestId("me-td4-certificate").count();
  console.log(`td4 certificates: ${approved} issued; admin sees ${mine} of their own`);
  if (mine > 0) {
    await expect(myTd4.getByTestId("me-td4-certificate").first()).toContainText("Gross earnings");
    const href = await myTd4.getByTestId("me-td4-print").first().getAttribute("href");
    const print = await page.request.get(href!);
    expect(print.ok()).toBe(true);
  }
  await page.screenshot({ path: `${SHOTS}/me-td4.png`, fullPage: true }).catch(() => undefined);
});

test("a correction after issue: amend, approve, issue; the old version is superseded", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  // Move one allowance off the TD4 so some issued certificates no longer match.
  await page.goto("/payroll/settings/td4");
  const phone = page.getByTestId("td4-pay-item").filter({ hasText: "Phone Allowance" }).first();
  test.skip((await phone.count()) === 0, "no Phone Allowance pay item on staging");
  await phone.locator("select").selectOption("notReported");
  await page.getByTestId("td4-pay-items-save").click();
  await expect(page.getByText("TD4 pay items saved.").first()).toBeVisible({ timeout: SETTLE });

  await page.goto("/reports/payroll/td4?year=2026");
  const changedRow = page.getByTestId("td4-table").first().locator("tbody tr").filter({ has: page.getByTestId("td4-cert-status").filter({ hasText: "changed" }) }).first();
  await expect(changedRow).toBeVisible({ timeout: SETTLE });
  await changedRow.getByTestId("td4-employee-link").click();
  await expect(page.getByRole("main").getByTestId("td4-amend-form")).toBeVisible({ timeout: SETTLE });
  await expect(page.getByRole("main").getByTestId("td4-amend-differences")).toContainText("Gross Earnings");
  const detailUrl = page.url();
  await page.getByRole("main").getByTestId("td4-amend-reason").fill("Phone allowance is not taxable income (E2E)");
  await page.getByRole("main").getByTestId("td4-amend-submit").click();
  await expect(page.getByText(/Amendment drafted as version 2/).first()).toBeVisible({ timeout: SETTLE });

  const approver = await signIn(browser, APPROVER);
  await approver.goto("/reports/payroll/td4?year=2026");
  await approver.getByTestId("td4-approve").first().click();
  await expect(approver.getByText(/Approved 1 TD4 certificate/).first()).toBeVisible({ timeout: SETTLE });

  await page.goto("/reports/payroll/td4?year=2026");
  await page.getByTestId("td4-issue").first().click();
  await expect(page.getByText(/Issued 1 TD4 certificate/).first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.getByTestId("td4-amended-return").first()).toBeVisible({ timeout: SETTLE });

  await page.goto(detailUrl);
  const versions = page.getByRole("main").getByTestId("td4-certificate-version");
  await expect(versions).toHaveCount(2, { timeout: SETTLE });
  await expect(versions.nth(0)).toContainText("Issued");
  await expect(versions.nth(0)).toContainText("Phone allowance is not taxable income");
  await expect(versions.nth(0).getByTestId("td4-version-changes")).toContainText("Gross Earnings");
  await expect(versions.nth(1)).toContainText("Superseded");
  await page.screenshot({ path: `${SHOTS}/td4-amendment.png`, fullPage: true }).catch(() => undefined);
});
