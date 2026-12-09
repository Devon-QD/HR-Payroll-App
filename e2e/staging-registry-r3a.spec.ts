import { expect, test, type Page } from "playwright/test";

/**
 * Records & Governance R3a on STAGING (staging data only; never production):
 *  - reference types of kind Correspondence, Meeting and Decision
 *  - an incoming letter whose reply is overdue shows under "Reply overdue";
 *    the reply is recorded on the letter
 *  - an action on the letter is added, then marked done with evidence
 *  - "Add decision" on a meeting opens the form with the meeting chosen;
 *    the meeting then lists the decision
 *  - the Actions, Meetings and Reports pages
 * Screenshots of the new screens go to E2E_BASELINE_DIR when set.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const LETTER_TYPE = `E2E Letter ${RUN}`;
const MEETING_TYPE = `E2E Board Meeting ${RUN}`;
const DECISION_TYPE = `E2E Board Decision ${RUN}`;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

let letterHref = "";
let meetingHref = "";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/registry-r3a-${name}.png`, fullPage: true });
}

async function chooseOption(page: Page, selector: string, text: string) {
  const select = page.locator(selector).filter({ visible: true }).first();
  const value = await select.evaluate((el, wanted) => {
    const option = [...(el as HTMLSelectElement).options].find((o) => o.text.includes(wanted));
    return option?.value ?? null;
  }, text);
  expect(value, `${text} is offered`).not.toBeNull();
  await select.selectOption(value!);
}

async function firstRealOption(page: Page, selector: string) {
  const select = page.locator(selector).filter({ visible: true }).first();
  const value = await select.evaluate((el) => [...(el as HTMLSelectElement).options].map((o) => o.value).find(Boolean) ?? null);
  expect(value, `${selector} has a choice`).not.toBeNull();
  await select.selectOption(value!);
}

async function makeType(page: Page, name: string, code: string, kind: string) {
  await page.goto("/settings/registry/types/new");
  await page.locator('input[name="name"]').first().fill(name);
  await page.locator('input[name="code"]').first().fill(code);
  await page.locator('input[name="startsWith"]').first().fill(code);
  await chooseOption(page, 'select[name="recordKind"]', kind);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: 20_000 });
}

async function generate(page: Page, subject: string): Promise<string> {
  await page.locator('input[name="subject"]').first().fill(subject);
  await page.locator('textarea[name="description"]').first().fill(`Staging check ${RUN}`);
  await page.getByRole("button", { name: "Generate & Register" }).first().click();
  await expect(page.getByTestId("issued-reference").filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "View record" }).first().click();
  await page.waitForURL((url) => /^\/registry\/[^/]+$/.test(url.pathname) && url.pathname !== "/registry/new", { timeout: 20_000 });
  return new URL(page.url()).pathname;
}

test("types of kind Correspondence, Meeting and Decision", async ({ page }) => {
  await signIn(page);
  await makeType(page, LETTER_TYPE, `L${RUN}`, "Correspondence");
  await makeType(page, MEETING_TYPE, `M${RUN}`, "Meeting");
  await makeType(page, DECISION_TYPE, `D${RUN}`, "Decision");
});

test("an incoming letter with an overdue reply, an action done with evidence, and the reply recorded", async ({ page }) => {
  await signIn(page);
  await page.goto("/registry/new");
  await chooseOption(page, 'select[name="referenceTypeId"]', LETTER_TYPE);
  const fields = page.getByTestId("correspondence-fields").first();
  await expect(fields).toBeVisible({ timeout: 15_000 });
  await fields.locator('input[name="counterpartName"]').fill("Permanent Secretary");
  await fields.locator('input[name="counterpartOrganisation"]').fill(`Ministry ${RUN}`);
  await fields.locator('input[name="theirReference"]').fill(`MIN/${RUN}`);
  await fields.locator('input[name="transmittedOn"]').fill(iso(-10));
  await fields.locator('input[name="responseRequired"]').check();
  await fields.locator('input[name="responseDueDate"]').fill(iso(-2));
  await shot(page, "letter-form");
  letterHref = await generate(page, `Request for staffing figures ${RUN}`);
  await expect(page.getByTestId("correspondence-details")).toContainText("Overdue", { timeout: 15_000 });

  await page.goto(`/registry/correspondence?view=overdue&q=${RUN}`);
  await expect(page.getByTestId("correspondence-table")).toContainText(`Ministry ${RUN}`, { timeout: 15_000 });
  await shot(page, "correspondence-overdue");

  // Action: add, then mark done with evidence.
  await page.goto(letterHref);
  await page.getByRole("button", { name: "Add action" }).first().click();
  const form = page.getByTestId("add-action-form");
  await form.locator('input[name="title"]').fill(`Send staffing figures ${RUN}`);
  await firstRealOption(page, '[data-testid="add-action-form"] select[name="ownerUserId"]');
  await form.locator('input[name="dueDate"]').fill(iso(5));
  await form.getByRole("button", { name: "Add action" }).click();
  const list = page.getByTestId("registry-actions").first();
  await expect(list).toContainText(`Send staffing figures ${RUN}`, { timeout: 15_000 });
  await list.getByRole("button", { name: `Update Send staffing figures ${RUN}` }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('select[name="status"]').selectOption("DONE");
  await dialog.locator('textarea[name="evidenceNote"]').fill("Figures e-mailed to the Ministry");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(list).toContainText("Done", { timeout: 15_000 });
  await expect(list).toContainText("Figures e-mailed to the Ministry");

  // Reply recorded: no longer awaiting.
  await page.getByRole("button", { name: "Record reply" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Record reply" }).click();
  await expect(page.getByTestId("correspondence-details")).toContainText("Replied", { timeout: 15_000 });
  await shot(page, "letter-record");

  await page.goto(`/registry/correspondence?view=awaiting&q=${RUN}`);
  await expect(page.getByTestId("correspondence-table")).not.toContainText(`Ministry ${RUN}`);
});

test("a meeting, a decision added from it, and the meeting lists the decision", async ({ page }) => {
  await signIn(page);
  await page.goto("/registry/new");
  await chooseOption(page, 'select[name="referenceTypeId"]', MEETING_TYPE);
  const fields = page.getByTestId("meeting-fields").first();
  await expect(fields).toBeVisible({ timeout: 15_000 });
  await fields.locator('input[name="bodyName"]').fill(`Board ${RUN}`);
  await fields.locator('input[name="meetingDate"]').fill(iso(7));
  meetingHref = await generate(page, `Board meeting ${RUN}`);
  await expect(page.getByTestId("meeting-details")).toContainText(`Board ${RUN}`);

  await page.getByRole("button", { name: "Add decision" }).first().click();
  await page.waitForURL(/\/registry\/new\?/, { timeout: 20_000 });
  await expect(page.getByTestId("decision-fields")).toBeVisible({ timeout: 15_000 });
  const meetingId = meetingHref.split("/").pop()!;
  await expect(page.locator('select[name="meetingRecordId"]').first()).toHaveValue(meetingId);
  await shot(page, "decision-form");
  await generate(page, `Staffing plan approved ${RUN}`);
  await expect(page.getByTestId("decision-details")).toContainText(`Board ${RUN}`, { timeout: 15_000 });
  await expect(page.getByTestId("decision-details").getByRole("link").first()).toHaveAttribute("href", meetingHref);

  await page.goto(meetingHref);
  await expect(page.getByTestId("meeting-decisions")).toContainText(`Staffing plan approved ${RUN}`, { timeout: 15_000 });
  await shot(page, "meeting-record");

  await page.goto("/registry/meetings");
  await expect(page.getByTestId("meetings-table")).toContainText(`Board ${RUN}`, { timeout: 15_000 });
  await shot(page, "meetings");
});

test("the Actions and Reports pages", async ({ page }) => {
  await signIn(page);
  await page.goto("/registry/actions?view=done");
  await expect(page.getByTestId("registry-actions").first()).toContainText(`Send staffing figures ${RUN}`, { timeout: 15_000 });
  await shot(page, "actions");
  await page.goto("/registry/reports");
  const report = page.getByTestId("registry-report");
  await expect(report).toContainText("Correspondence", { timeout: 15_000 });
  await expect(report).toContainText("Actions");
  await shot(page, "reports");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/^registry-report-.*\.csv$/);
});
