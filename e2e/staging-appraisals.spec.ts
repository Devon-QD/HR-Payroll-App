import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Appraisal rounds and job description uploads on STAGING (v0.47.0). Writes
 * staging data only.
 *
 * Whole path: HR creates a template and a round for one employee, sets the
 * supervisor (HR override) → blind self and supervisor ratings → the
 * supervisor finalises (70/30 pre-fill, gap flag) → the employee queries →
 * the supervisor answers → both sign → HR review → General Manager approval
 * → locked, printable copy. Then a job description is uploaded twice for the
 * employee's position; the employee opens the current one only.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_NAME = process.env.E2E_EMPLOYEE_NAME ?? "";
const SUPERVISOR = process.env.E2E_APPROVER_EMAIL ?? "";
const SUPERVISOR_NAME = process.env.E2E_APPROVER_NAME ?? "";
const GM = process.env.E2E_GM_EMAIL ?? "";
const OUTSIDER = process.env.E2E_APPRAISAL_OUTSIDER_EMAIL ?? "";
const POSITION_ID = process.env.E2E_EMPLOYEE_POSITION_ID ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !EMPLOYEE_NAME || !SUPERVISOR || !SUPERVISOR_NAME || !GM || !PASSWORD,
  "staging only",
);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });

const RUN = Date.now().toString().slice(-6);
const TEMPLATE = `E2E appraisal template ${RUN}`;
const ROUND = `E2E appraisal round ${RUN}`;
let appraisalPath = "";

function day(offset: number, from = new Date()): string {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
// A period no earlier run used (same-period appraisals are skipped).
const PERIOD_END = day(-((Number(RUN) % 4000) + 400));
const PERIOD_START = day(-364, new Date(`${PERIOD_END}T00:00:00Z`));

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

async function openAppraisal(page: Page) {
  await page.goto(appraisalPath);
  await expect(page.getByTestId("appraisal-stage").filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE });
}

/** Rate every question: `pick(i)` gives the rating for question i. */
async function rateAll(page: Page, pick: (i: number) => number) {
  const questions = page.getByTestId("appraisal-question").filter({ visible: true });
  const count = await questions.count();
  expect(count).toBeGreaterThan(3);
  for (let i = 0; i < count; i += 1) {
    await questions.nth(i).locator(`input[type="radio"][value="${pick(i)}"]`).check({ force: true });
  }
  return count;
}

test("HR creates a template and starts a round for one employee", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/appraisals/templates/new");
  await page.getByTestId("template-name").filter({ visible: true }).fill(TEMPLATE);
  await page.getByTestId("template-status").filter({ visible: true }).selectOption("ACTIVE");
  await page.getByTestId("template-save").filter({ visible: true }).click();
  await page.waitForURL(/\/appraisals\/templates\/(?!new$)[a-z0-9]+$/, { timeout: SETTLE });

  await page.goto("/appraisals/rounds/new");
  await page.getByTestId("round-title").filter({ visible: true }).fill(ROUND);
  await page.getByTestId("round-template").filter({ visible: true }).selectOption({ label: TEMPLATE });
  await page.getByTestId("round-periodStart").filter({ visible: true }).fill(PERIOD_START);
  await page.getByTestId("round-periodEnd").filter({ visible: true }).fill(PERIOD_END);
  await page.getByTestId("round-selfDueDate").filter({ visible: true }).fill(day(10));
  await page.getByTestId("round-supervisorDueDate").filter({ visible: true }).fill(day(14));
  await page.getByTestId("round-completeByDate").filter({ visible: true }).fill(day(30));
  await page.getByTestId("round-audience-SELECTED").filter({ visible: true }).check();
  await page.getByLabel("Filter people").fill(EMPLOYEE_NAME);
  await page.getByTestId("round-people").filter({ visible: true }).getByLabel(EMPLOYEE_NAME, { exact: true }).check();
  await page.getByTestId("round-create").filter({ visible: true }).click();
  await page.waitForURL(/\/appraisals\/rounds\/(?!new$)[a-z0-9]+$/, { timeout: SETTLE });
  const rows = page.getByTestId("round-appraisals").filter({ visible: true }).getByTestId("appraisal-row");
  await expect(rows).toHaveCount(1);
  await rows.first().click();
  await page.waitForURL(/\/appraisals\/[a-z0-9]+$/, { timeout: SETTLE });
  appraisalPath = new URL(page.url()).pathname;

  // HR override of the reporting-line supervisor (also makes the test certain who rates).
  await page.getByRole("button", { name: "Change supervisor" }).click();
  const select = page.locator('select[name="supervisorUserId"]');
  const value = await select.locator("option", { hasText: SUPERVISOR_NAME }).first().getAttribute("value");
  await select.selectOption(value!);
  await page.getByLabel("Reason").fill("E2E: the line manager for this test.");
  await page.getByTestId("appraisal-hr-tools").filter({ visible: true }).getByRole("button", { name: "Change supervisor" }).last().click();
  // The reporting line may already give this supervisor.
  await expect(page.getByText(/is now the supervisor|already the supervisor/).first()).toBeVisible({ timeout: SETTLE });
  await page.reload();
  await expect(page.getByText(SUPERVISOR_NAME).first()).toBeVisible();
});

test("ratings are blind; a 5 without a comment is refused", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await openAppraisal(page);
  await expect(page.getByTestId("appraisal-rating-form").filter({ visible: true })).toBeVisible();
  // Q1 = 5 (needs a comment), the rest 4.
  await rateAll(page, (i) => (i === 0 ? 5 : 4));
  await page.getByTestId("appraisal-submit-ratings").filter({ visible: true }).click();
  await expect(page.getByText(/Add a comment to explain a rating of 5/).first()).toBeVisible({ timeout: SETTLE });
  await page.getByTestId("appraisal-question").filter({ visible: true }).first().getByRole("textbox").fill("E2E: led the move to the new site.");
  await page.getByTestId("appraisal-submit-ratings").filter({ visible: true }).click();
  await expect(page.getByTestId("appraisal-blind-note").filter({ visible: true })).toBeVisible({ timeout: SETTLE });
  await expect(page.getByTestId("appraisal-comparison").filter({ visible: true })).toHaveCount(0);

  // The supervisor rates without seeing the employee's ratings.
  const sup = await signIn(browser, SUPERVISOR);
  await openAppraisal(sup);
  await expect(sup.getByTestId("appraisal-rating-form").filter({ visible: true })).toBeVisible();
  await expect(sup.getByText("E2E: led the move to the new site.")).toHaveCount(0);
  await expect(sup.getByTestId("appraisal-comparison").filter({ visible: true })).toHaveCount(0);
  // Q1 = 2 (a gap of 3 with the employee's 5), the rest 3.
  await rateAll(sup, (i) => (i === 0 ? 2 : 3));
  await sup.getByTestId("appraisal-submit-ratings").filter({ visible: true }).click();
  await expect(sup.getByTestId("appraisal-finalise-form").filter({ visible: true })).toBeVisible({ timeout: SETTLE });
});

test("the supervisor finalises: 70/30 pre-fill, gap flagged, final edited", async ({ browser }) => {
  const page = await signIn(browser, SUPERVISOR);
  await openAppraisal(page);
  const form = page.getByTestId("appraisal-finalise-form").filter({ visible: true });
  await expect(form.getByTestId("appraisal-gap-count")).toContainText("1 question");
  const first = form.locator("tr[data-gap]").first();
  // 0.7 × 2 + 0.3 × 5 = 2.9
  await expect(first.getByRole("spinbutton")).toHaveValue("2.9");
  await first.getByRole("spinbutton").fill("3.0");
  await form.locator('textarea[name="supervisorComments"]').fill("E2E: a solid year; see the development plan.");
  await form.locator('textarea[name="developmentPlan"]').fill("E2E: project management course.");
  await expect(form.getByTestId("appraisal-overall")).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/appraisal-finalise.png`, fullPage: true });
  await page.getByTestId("appraisal-finalise-submit").filter({ visible: true }).click();
  await expect(page.getByTestId("appraisal-stage").filter({ visible: true }).first()).toHaveText(/employee review/i, { timeout: SETTLE });
});

test("the employee queries once; the supervisor answers", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await openAppraisal(page);
  await expect(page.getByTestId("appraisal-comparison").filter({ visible: true })).toContainText("3.0");
  await page.getByTestId("appraisal-open-query").filter({ visible: true }).click();
  await page.getByTestId("appraisal-query-reason").filter({ visible: true }).fill("E2E: I think question 1 deserves a 4; the site move finished early.");
  await page.getByTestId("appraisal-query-submit").filter({ visible: true }).click();
  await expect(page.getByTestId("appraisal-stage").filter({ visible: true }).first()).toHaveText(/quer/i, { timeout: SETTLE });

  const sup = await signIn(browser, SUPERVISOR);
  await openAppraisal(sup);
  await expect(sup.getByTestId("appraisal-answer-form").filter({ visible: true })).toContainText("site move finished early");
  await sup.getByTestId("appraisal-query-response").filter({ visible: true }).fill("E2E: agreed it finished early; the budget overran, so 3 stays.");
  await sup.getByTestId("appraisal-answer-submit").filter({ visible: true }).click();
  await expect(sup.getByTestId("appraisal-stage").filter({ visible: true }).first()).toHaveText(/sign/i, { timeout: SETTLE });
});

test("both sign; a wrong name is refused", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await openAppraisal(page);
  const form = page.getByTestId("appraisal-sign-employee").filter({ visible: true });
  await form.getByTestId("appraisal-sign-agree").check();
  await form.getByTestId("appraisal-sign-name").fill("Somebody Else");
  await form.getByTestId("appraisal-sign-submit").click();
  await expect(page.getByText(/Type your name as it is on your record/).first()).toBeVisible({ timeout: SETTLE });
  await form.getByTestId("appraisal-sign-name").fill(EMPLOYEE_NAME);
  await form.getByTestId("appraisal-sign-submit").click();
  await expect(page.getByTestId("appraisal-sign-employee").filter({ visible: true })).toHaveCount(0, { timeout: SETTLE });

  const sup = await signIn(browser, SUPERVISOR);
  await openAppraisal(sup);
  const supForm = sup.getByTestId("appraisal-sign-supervisor").filter({ visible: true });
  await supForm.getByTestId("appraisal-sign-agree").check();
  await supForm.getByTestId("appraisal-sign-name").fill(SUPERVISOR_NAME);
  await supForm.getByTestId("appraisal-sign-submit").click();
  await expect(sup.getByTestId("appraisal-stage").filter({ visible: true }).first()).toHaveText(/HR review/i, { timeout: SETTLE });
});

test("HR reviews and the General Manager approves; it locks with a printable copy", async ({ browser }) => {
  const hr = await signIn(browser, ADMIN);
  await openAppraisal(hr);
  await hr.getByTestId("appraisal-decision-comment-hr").filter({ visible: true }).fill("E2E: complete.");
  await hr.getByTestId("appraisal-approve-hr").filter({ visible: true }).click();
  await expect(hr.getByTestId("appraisal-stage").filter({ visible: true }).first()).toHaveText(/General Manager/i, { timeout: SETTLE });

  const gm = await signIn(browser, GM);
  // On the General Manager's To do list.
  await gm.goto("/appraisals?tab=todo");
  await expect(gm.getByTestId("appraisal-todo").filter({ visible: true })).toContainText(EMPLOYEE_NAME, { timeout: SETTLE });
  await openAppraisal(gm);
  await gm.getByTestId("appraisal-approve-gm").filter({ visible: true }).click();
  await expect(gm.getByTestId("appraisal-stage").filter({ visible: true }).first()).toHaveText(/Approved/i, { timeout: SETTLE });
  await expect(gm.getByTestId("appraisal-print-link").filter({ visible: true }).first()).toBeVisible();

  const print = await signIn(browser, EMPLOYEE);
  await print.goto(`${appraisalPath}/print`);
  const doc = print.getByTestId("appraisal-print-document").filter({ visible: true });
  await expect(doc).toContainText("Approved and locked", { timeout: SETTLE });
  await expect(doc).toContainText("acknowledged, not necessarily agreed");
  await expect(doc).toContainText(EMPLOYEE_NAME);
  if (SHOTS) await print.screenshot({ path: `${SHOTS}/appraisal-print.png`, fullPage: true });
  // Locked: no step forms for anyone.
  await openAppraisal(print);
  await expect(print.getByTestId("appraisal-rating-form").filter({ visible: true })).toHaveCount(0);
  await expect(print.getByTestId("appraisal-review-forms").filter({ visible: true })).toHaveCount(0);
});

test("confidential: someone outside the appraisal gets not found", async ({ browser }) => {
  test.skip(!OUTSIDER, "no outsider login on this staging copy");
  const page = await signIn(browser, OUTSIDER);
  await page.goto(appraisalPath);
  await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
});

const pdf = (label: string) =>
  Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\n% ${label}\ntrailer<</Root 1 0 R>>\n%%EOF\n`);

test("HR uploads job description versions; the employee opens only the current one", async ({ browser }) => {
  test.skip(!POSITION_ID, "the employee has no position on this staging copy");
  const hr = await signIn(browser, ADMIN);
  await hr.goto(`/people/structure/positions/${POSITION_ID}`);
  const panel = hr.getByTestId("job-description-panel").filter({ visible: true });
  for (const version of ["first", "second"]) {
    await panel.locator('input[name="file"]').setInputFiles({ name: `E2E-JD-${version}.pdf`, mimeType: "application/pdf", buffer: pdf(version) });
    await panel.locator('input[name="note"]').fill(`E2E ${version} upload`);
    await panel.getByRole("button", { name: "Upload" }).click();
    await expect(panel).toContainText(`E2E-JD-${version}.pdf`, { timeout: SETTLE });
  }
  await expect(panel.getByTestId("job-description-versions")).toContainText("E2E-JD-first.pdf");
  const earlierHref = await panel.getByTestId("job-description-versions").getByTestId("job-description-file-link").first().getAttribute("href");
  if (SHOTS) await hr.screenshot({ path: `${SHOTS}/job-description-panel.png`, fullPage: true });

  const me = await signIn(browser, EMPLOYEE);
  await me.goto("/me/job-description");
  const card = me.getByTestId("employee-job-description").filter({ visible: true });
  await expect(card).toContainText("E2E-JD-second.pdf", { timeout: SETTLE });
  const href = await card.getByTestId("job-description-file-link").getAttribute("href");
  const current = await me.request.get(href!);
  expect(current.status()).toBe(200);
  expect(current.headers()["content-type"]).toContain("application/pdf");
  // Earlier versions are for HR only.
  const earlier = await me.request.get(earlierHref!);
  expect(earlier.status()).toBe(404);
});

test("rounds list the people; tables name both raters; HR deletes the appraisal (v0.69.0)", async ({ browser }) => {
  const hr = await signIn(browser, ADMIN);
  await hr.goto("/appraisals?tab=rounds");
  const round = hr.getByTestId("appraisal-rounds").filter({ visible: true }).locator("li", { hasText: ROUND });
  await expect(round.getByTestId("appraisal-round-employees")).toContainText(EMPLOYEE_NAME, { timeout: SETTLE });

  await openAppraisal(hr);
  const table = hr.getByTestId("appraisal-comparison").filter({ visible: true });
  await expect(table.locator("thead")).toContainText(EMPLOYEE_NAME);
  await expect(table.locator("thead")).toContainText(SUPERVISOR_NAME);
  await expect(table.locator("thead")).not.toContainText("Suggested");
  // The supervisor changed one final from the 70/30 blend (2.9 → 3.0).
  await expect(table.getByTestId("appraisal-final-adjusted")).toHaveCount(1);

  await hr.getByTestId("appraisal-open-delete").filter({ visible: true }).click();
  const form = hr.getByTestId("appraisal-delete-form").filter({ visible: true });
  await form.getByTestId("appraisal-delete-reason").fill("E2E: clearing test data.");
  await form.getByTestId("appraisal-delete-confirm").fill("delete");
  await form.getByTestId("appraisal-delete-submit").click();
  await expect(hr.getByText("Type DELETE to confirm.").first()).toBeVisible({ timeout: SETTLE });
  await form.getByTestId("appraisal-delete-confirm").fill("DELETE");
  await form.getByTestId("appraisal-delete-submit").click();
  await expect(hr.getByText(/Appraisal for .* deleted\./).first()).toBeVisible({ timeout: SETTLE });
  await hr.waitForURL(/\/appraisals\/rounds\/[a-z0-9]+$/, { timeout: SETTLE });
  await expect(hr.getByTestId("round-appraisals").filter({ visible: true }).getByTestId("appraisal-row")).toHaveCount(0);
  await hr.goto(appraisalPath);
  await expect(hr.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
});
