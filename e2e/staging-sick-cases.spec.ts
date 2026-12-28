import { expect, test, type Page } from "playwright/test";

import { setSickLeaveEntry } from "./sick-leave-entry";

/**
 * Extended sick leave on STAGING (step 3): with a sick leave policy in force,
 * a sick request past the ordinary balance is accepted; only the ordinary
 * days come off the balance, the rest are extended days with proposed
 * stages and pay held, and a case opens. Without a policy the same request
 * is refused as before. Step 4: an HR officer decides the pay of the
 * extended days within the policy, is refused an exception without a reason
 * or a workflow, records an outside authority's decision and adds a document.
 * The request is withdrawn and the policy archived.
 *
 * The staging employee has 14 sick days in the contract year from
 * 2027-01-12. Sick Leave charges the weekends inside an absence, so 1–26
 * March 2027 is 26 days: 1–14 March ordinary, 12 extended from 15 March.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
/** An HR officer: holds leave.medical.view (step 4), which administrators do not get. */
const MEDICAL = process.env.E2E_CASES_HR_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const FROM = "2027-03-01";
const TO = "2027-03-26";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(420_000);
test.describe.configure({ mode: "serial" });

// These days are ahead: sick leave normally waits until the day has passed.
test.beforeAll(({ browser }) => setSickLeaveEntry(browser, "ANY_TIME"));
test.afterAll(({ browser }) => setSickLeaveEntry(browser, "AFTER_DAY"));

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

/**
 * Payroll counts approved leave only. The route waits on the employee's own
 * officers, who have no test login, so the admin hands each waiting stage to
 * the HR officer (by name), who signs it. Returns false if it got stuck.
 */
async function approveRequest(page: Page, requestId: string, officerName: string): Promise<boolean> {
  const approved = page.locator("main").getByText(/^(Approved|Received|Recorded)$/).first();
  const decide = page.getByTestId("governed-decision");
  for (let round = 0; round < 6; round += 1) {
    // The HR officer signs every stage waiting for them (shared HR stages too).
    await signIn(page, MEDICAL);
    for (let stage = 0; stage < 4; stage += 1) {
      await page.goto(`/people/leave/${requestId}`);
      const state = await Promise.race([
        decide.waitFor({ timeout: 15_000 }).then(() => "sign" as const),
        approved.waitFor({ timeout: 15_000 }).then(() => "approved" as const),
      ]).catch(() => "other" as const);
      if (state === "approved") return true;
      if (state === "other") break;
      const before = await page.getByText(/^(Done)$/).count();
      await decide.getByRole("button", { name: /^(approve|recommend|confirm|verify|acknowledge|process|complete)/i }).first().click();
      await expect.poll(async () => { await page.reload(); return page.getByText(/^(Done)$/).count(); }, { timeout: SETTLE }).toBeGreaterThan(before);
    }
    // Otherwise the admin hands the waiting stage to the HR officer.
    await signIn(page, ADMIN);
    await page.goto(`/people/leave/${requestId}`);
    const choose = page.getByRole("button", { name: "Choose officer" }).first();
    const state = await Promise.race([
      choose.waitFor({ timeout: SETTLE }).then(() => "waiting" as const),
      approved.waitFor({ timeout: SETTLE }).then(() => "approved" as const),
    ]).catch(() => "stuck" as const);
    if (state === "approved") return true;
    if (state === "stuck") return false;
    await choose.click();
    const drawer = page.getByRole("dialog");
    await drawer.getByLabel("Officer").selectOption({ label: officerName });
    await drawer.getByLabel("Reason").fill("E2E: the officer has no test login");
    await drawer.getByRole("button", { name: "Send to officer" }).click();
    await expect(drawer).toHaveCount(0, { timeout: SETTLE });
  }
  return false;
}

/** Fills the request form as far as sending it; returns the message shown when it is refused. */
async function sendSickRequest(page: Page): Promise<"sent" | string> {
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  await form.getByRole("button", { name: /Sick Leave/ }).click();
  await form.getByLabel("First day").fill(FROM);
  await form.getByLabel("Last day").fill(TO);
  await expect(form.getByTestId("leave-days-result")).toBeVisible({ timeout: SETTLE });
  await form.getByRole("button", { name: "Continue" }).click();
  // Supporting info: the medical certificate for an absence longer than 2 days.
  const attachment = form.locator('input[type="file"][name="attachment"]');
  if (await attachment.isVisible().catch(() => false)) {
    await attachment.setInputFiles({ name: "certificate.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% e2e certificate\n%%EOF\n") });
  }
  for (let i = 0; i < 4 && !(await form.getByRole("heading", { name: /check your request/i }).isVisible()); i += 1) {
    await form.getByRole("button", { name: "Continue" }).click();
    await page.waitForTimeout(500);
  }
  await expect(form.getByRole("heading", { name: /check your request/i })).toBeVisible({ timeout: SETTLE });
  await page.getByRole("button", { name: "Send request" }).click();
  const sent = page.waitForURL((url) => !url.pathname.endsWith("/leave/new"), { timeout: SETTLE }).then(() => "sent" as const);
  const message = page.getByText(/exceeds the available balance/).first();
  const refused = message.waitFor({ timeout: SETTLE }).then(() => message.innerText());
  return Promise.race([sent, refused]);
}

test("extended sick leave: refused without a policy, accepted under one", async ({ page }) => {
  // No policy covers anyone on a fresh copy of production: refused as before.
  await signIn(page, EMPLOYEE);
  const before = await sendSickRequest(page);
  expect(before).not.toBe("sent");
  expect(before).toMatch(/exceeds the available balance of 14/);
  expect(before).toMatch(/no sick leave policy covers/);

  // HR sets one up for everyone, with two stages, in force today.
  await signIn(page, ADMIN);
  const name = `E2E extended sick ${Date.now()}`;
  await page.goto("/people/leave/sick-policies");
  await page.getByTestId("sick-policy-create").locator('input[name="name"]').fill(name);
  await page.getByTestId("sick-policy-create").getByRole("button", { name: "Add policy" }).click();
  await page.waitForURL(/\/people\/leave\/sick-policies\/[^/]+$/, { timeout: SETTLE });
  const policyUrl = page.url();
  const editor = page.getByTestId("sick-policy-editor");
  await editor.locator('input[name="rank"]').fill(String(950 + (Date.now() % 40)));
  await editor.getByRole("button", { name: "Add stage" }).click();
  await editor.getByRole("button", { name: "Add stage" }).click();
  await editor.getByLabel("Stage 1 length").fill("3");
  await editor.getByLabel("Stage 1 pay").selectOption({ label: "Full pay" });
  await editor.getByLabel("Stage 2 length").fill("30");
  await editor.getByLabel("Stage 2 pay").selectOption({ label: "Half pay" });
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible({ timeout: SETTLE });
  const activate = page.getByTestId("sick-policy-activate");
  await activate.getByLabel(/I have checked/).check();
  await activate.getByRole("button", { name: "Activate version 1" }).click();
  await expect(page.getByText("Version 1 is in force from today.")).toBeVisible({ timeout: SETTLE });

  // The same request now goes through: 12 days past the balance, a case opens.
  await signIn(page, EMPLOYEE);
  expect(await sendSickRequest(page)).toBe("sent");
  const card = page.getByTestId("sick-extended-card");
  await expect(card).toBeVisible({ timeout: SETTLE });
  await expect(card).toContainText("12 days from 15 Mar 2027");
  await expect(card).toContainText(name);
  await expect(card).toContainText("They take nothing from the balance.");
  await expect(card).toContainText("Pay for these days is held until their pay is decided.");
  await expect(page.getByTestId("sick-extended-stages")).toContainText("Stage 1: 3 days");
  await expect(page.getByTestId("sick-extended-stages")).toContainText("Full pay");
  await expect(page.getByTestId("sick-extended-stages")).toContainText("Stage 2: 9 days");
  await expect(page.getByTestId("sick-extended-stages")).toContainText("Half pay");
  await expect(card).toContainText(/Case SLC-2027-\d{4} · open/);
  const requestUrl = page.url();
  const requestId = new URL(requestUrl).pathname.split("/").filter(Boolean).at(-1)!;

  if (MEDICAL) {
    await signIn(page, ADMIN);
    await page.goto(`/people/leave/${requestId}`);
    await page.getByTestId("sick-case-link").click();
    await page.waitForURL(/\/people\/leave\/sick-cases\/[^/]+$/, { timeout: SETTLE });
    const caseUrl = page.url();
    const marchPayslip = async () => {
      await signIn(page, ADMIN);
      await page.goto(caseUrl);
      await page.getByTestId("sick-case-payslips").getByRole("link", { name: "Payslip preview, March 2027" }).click();
      await page.waitForURL(/\/payslip\?period=2027-03/, { timeout: SETTLE });
    };

    // Step 4: the HR officer decides the first three days (Full pay) on the case page.
    await signIn(page, MEDICAL);
    await page.goto(caseUrl);
    const periods = page.getByTestId("sick-case-periods");
    await expect(periods).toContainText("15 Mar 2027 to 26 Mar 2027");
    await expect(periods).toContainText("Not decided · pay held");
    const decide = page.getByTestId("sick-case-decide");
    const rows = decide.getByTestId("sick-case-decide-row");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).getByLabel("Pay class")).toHaveValue(/.+/);
    await rows.nth(1).getByRole("button", { name: "Remove period" }).click();
    // Within the policy, and no workflow chosen for it: decided at once.
    await decide.getByRole("button", { name: "Ask for this decision" }).click();
    await expect(page.getByText(/^Decided\./).first()).toBeVisible({ timeout: SETTLE });
    await expect(periods).toContainText("Full pay (100%)", { timeout: SETTLE });
    await expect(periods).toContainText("Not decided · pay held");
    const decisions = page.getByTestId("sick-case-decisions");
    const officerName = (await decisions.getByText(/^Asked for by /).first().innerText()).replace(/^Asked for by /, "").replace(/,.*$/, "").trim();

    // Payroll counts approved leave only.
    expect(await approveRequest(page, requestId, officerName), "the request could be approved").toBe(true);

    // Step 5: March holds back the undecided days in full, and nothing for the Full pay ones.
    await marchPayslip();
    await expect(page.getByText("Sick Leave past the balance (pay held until decided)").first()).toBeVisible({ timeout: SETTLE });
    await expect(page.getByText("Sick Leave at 100% (Full pay)")).toHaveCount(0);

    // The rest at Half pay, as the policy proposes: now half of those days is held back.
    await signIn(page, MEDICAL);
    await page.goto(caseUrl);
    await expect(rows).toHaveCount(1);
    await expect(rows.nth(0).getByLabel("From")).toHaveValue("2027-03-18");
    await decide.getByRole("button", { name: "Ask for this decision" }).click();
    await expect(page.getByText(/^Decided\./).first()).toBeVisible({ timeout: SETTLE });
    await expect(periods).toContainText("Half pay (50%)", { timeout: SETTLE });
    await expect(periods).not.toContainText("Not decided");
    await marchPayslip();
    await expect(page.getByText("Sick Leave at 50% (Half pay)").first()).toBeVisible({ timeout: SETTLE });
    await expect(page.getByText("Sick Leave past the balance (pay held until decided)")).toHaveCount(0);

    // Full pay on days the policy gives half pay is an exception.
    await signIn(page, MEDICAL);
    await page.goto(caseUrl);
    await rows.nth(0).getByLabel("Pay class").selectOption({ label: "Full pay (100%)" });
    await decide.getByRole("button", { name: "Ask for this decision" }).click();
    await expect(page.getByText("This is outside the policy, so give a reason.")).toBeVisible({ timeout: SETTLE });
    await decide.getByLabel("Reason").fill("E2E exception");
    await decide.getByRole("button", { name: "Ask for this decision" }).click();
    await expect(page.getByText(/Decisions outside the policy need a workflow/)).toBeVisible({ timeout: SETTLE });

    // An outside authority's decision is recorded and applied.
    await decide.getByTestId("sick-case-outside").check();
    await decide.getByLabel("Who decided").fill("Chief Personnel Officer");
    await decide.getByLabel("Their reference").fill("CPO/E2E/1");
    await decide.getByLabel("Date of the decision").fill(new Date().toISOString().slice(0, 10));
    await decide.getByRole("button", { name: "Record the decision" }).click();
    await expect(page.getByText(/^Decided\./).first()).toBeVisible({ timeout: SETTLE });
    await expect(decisions).toContainText("Outside authority", { timeout: SETTLE });
    await expect(decisions).toContainText("Decided by Chief Personnel Officer, reference CPO/E2E/1");
    await expect(decisions).toContainText("Within the policy");
    await expect(periods).not.toContainText("Half pay");

    // A document on the case opens for the HR officer, and is logged.
    const documents = page.getByTestId("sick-case-documents");
    await documents.getByLabel("File").setInputFiles({ name: "medical-board.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% e2e board report\n%%EOF\n") });
    await documents.getByRole("button", { name: "Add document" }).click();
    await expect(documents.getByRole("link", { name: "medical-board.pdf" })).toBeVisible({ timeout: SETTLE });
    const href = await documents.getByRole("link", { name: "medical-board.pdf" }).getAttribute("href");
    expect((await page.request.get(href!)).status()).toBe(200);

    // After the outside decision every extended day is Full pay: March holds nothing back.
    await marchPayslip();
    await expect(page.getByText("Sick Leave at 50% (Half pay)")).toHaveCount(0);
    await expect(page.getByText("Sick Leave past the balance (pay held until decided)")).toHaveCount(0);

    // NIS sickness claim: the HR officer starts it; payroll confirms NIBTT's amount.
    const caseHref = href!.replace(/\/documents\/.*$/, "");
    await page.goto(caseHref);
    const nis = page.getByTestId("sick-case-nis");
    await expect(nis).toContainText("Claim by");
    await nis.getByRole("button", { name: "Add a claim" }).click();
    const form = page.getByTestId("sick-case-nis-form");
    await form.getByLabel("Claim status").selectOption("SUBMITTED");
    await form.getByLabel("NIS reference").fill("NI15/E2E/1");
    await form.getByLabel("Sent to NIS").fill("2027-03-19");
    await form.getByRole("button", { name: "Save claim" }).click();
    const claim = page.getByTestId("sick-case-nis-claim");
    await expect(claim).toContainText("Submitted", { timeout: SETTLE });
    await expect(claim).toContainText("Ref NI15/E2E/1");
    await expect(claim).toContainText("Estimate");

    await signIn(page, ADMIN);
    await page.goto(caseHref);
    await page.getByRole("button", { name: /^Change the claim for/ }).click();
    await form.getByLabel("Claim status").selectOption("APPROVED");
    await form.getByLabel("NIS decided").fill("2027-04-02");
    await form.getByLabel("Confirmed amount").fill("1500");
    await form.getByRole("button", { name: "Save claim" }).click();
    // Staging's Sick Leave does not take the NIS benefit off pay: nothing changes.
    await expect(page.getByText(/doesn't take the NIS benefit off pay/).first()).toBeVisible({ timeout: SETTLE });
    await expect(page.getByTestId("sick-case-nis-confirmed")).toContainText("Confirmed 1,500.00");
    await expect(page.getByTestId("sick-case-nis-confirmed")).not.toContainText("next regular payslip");

    // The HR officer reviews the case; it can't close while the sick leave goes on.
    await signIn(page, MEDICAL);
    await page.goto(caseHref);
    const history = page.getByTestId("sick-case-history");
    await expect(history).toContainText("Opened");
    await history.getByRole("button", { name: "Record a review" }).click();
    await history.getByLabel("What the review found").fill("E2E: phased return discussed");
    await history.getByRole("button", { name: "Record the review" }).click();
    await expect(history).toContainText("E2E: phased return discussed", { timeout: SETTLE });
    await expect(history).toContainText("Reviewed");
    await history.getByRole("button", { name: "Close the case" }).click();
    await history.getByLabel("Why it closes").fill("E2E: back at work");
    await history.getByRole("button", { name: "Close the case" }).click();
    await expect(page.getByText(/The sick leave goes on to/).first()).toBeVisible({ timeout: SETTLE });
    await expect(history).not.toContainText("Closed");

    // Step 8: the register lists the case with its days and pay class; the
    // reports and their Excel downloads open. No medical detail on any of them.
    const caseNumber = (await page.getByRole("heading", { level: 1 }).first().textContent())?.match(/SLC-\d{4}-\d{4}/)?.[0];
    expect(caseNumber).toBeTruthy();
    await page.goto("/people/leave/sick-cases");
    const register = page.getByTestId("sick-register");
    const row = register.locator("tr", { has: page.getByRole("link", { name: caseNumber! }) });
    await expect(row).toContainText("Full pay", { timeout: SETTLE });
    await expect(row).not.toContainText("E2E: phased return discussed");
    await page.goto("/people/leave/sick-cases?tab=closed");
    await expect(page.getByRole("link", { name: caseNumber! })).toHaveCount(0);
    const registerXlsx = await page.request.get("/people/leave/sick-cases/export?tab=all&format=xlsx");
    expect(registerXlsx.status()).toBe(200);
    expect(registerXlsx.headers()["content-type"]).toContain("spreadsheetml");

    await signIn(page, ADMIN);
    await page.goto("/reports/people/sick-leave?from=2027-03-01&to=2027-03-31");
    await expect(page.getByTestId("sick-leave-report")).toContainText("Full pay", { timeout: SETTLE });
    expect((await page.request.get("/reports/people/sick-leave/export?from=2027-03-01&to=2027-03-31&format=xlsx")).status()).toBe(200);
    await page.goto("/reports/payroll/sick-leave-pay");
    await expect(page.getByRole("heading", { name: "Sick leave pay" })).toBeVisible({ timeout: SETTLE });
    expect((await page.request.get("/reports/payroll/sick-leave-pay/export?format=xlsx")).status()).toBe(200);

    // The employee cannot open the case or its documents.
    await signIn(page, EMPLOYEE);
    expect((await page.request.get(href!)).status()).toBe(404);
    // The page streams, so "not found" comes with status 200: check what shows.
    await page.goto(caseHref);
    await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
    await expect(page.getByTestId("sick-case-periods")).toHaveCount(0);
    await page.goto("/people/leave/sick-cases");
    await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
    await expect(page.getByTestId("sick-register")).toHaveCount(0);
    await page.goto(requestUrl);
  }

  // Put things back: withdraw the request while it waits (an approved one
  // stays; staging is refreshed before each release run), archive the policy.
  const withdraw = page.getByRole("button", { name: "Withdraw", exact: true });
  const opener = page.getByText("Withdraw request").first();
  if (!(await withdraw.isVisible()) && (await opener.isVisible().catch(() => false))) await opener.click();
  if (await withdraw.isVisible().catch(() => false)) {
    await withdraw.click();
    await expect(page.getByText(/withdrawn/i).first()).toBeVisible({ timeout: SETTLE });
  }
  await signIn(page, ADMIN);
  await page.goto(policyUrl);
  await page.getByLabel("Archived (covers nobody)").check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Archived: it covers nobody now.")).toBeVisible({ timeout: SETTLE });
});
