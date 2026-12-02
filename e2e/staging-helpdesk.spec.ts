import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Help desk write paths against STAGING ONLY (anonymised, disposable data;
 * the next refresh-staging.sh wipes it). Staging has no SMTP, so emails
 * stay in the outbox. run-e2e.sh passes:
 *   E2E_EMPLOYEE_EMAIL  — an employee-only account (the requester)
 *   E2E_DESK_HR_EMAIL   — an HR Officer: desk.hr.handle + desk.confidential
 *   E2E_ADMIN_EMAIL     — a system administrator: desk.hr.handle but NOT
 *                         desk.confidential (no automatic admin access)
 *
 *   1. Employee opens an HR ticket → HR replies and adds an internal note
 *      (never shown to the employee) → employee sees the reply and answers
 *      → HR resolves → employee confirms → closed.
 *   2. Requester takes a request back: delete before any reply (gone for
 *      everyone); after a desk reply delete is refused by the server and no
 *      longer offered → withdraw with a reason → the desk sees it withdrawn.
 *   3. Confidential: employee opens a grievance for the HR lead → the HR
 *      Officer sees it (Restricted); the administrator, who works the HR
 *      desk, does not see it in the queue, the inbox, or by direct link.
 *
 * Saves desktop and phone screenshots of the desk and the employee views.
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const DESK_HR = process.env.E2E_DESK_HR_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const ALLOW_LOCAL = process.env.E2E_ALLOW_LOCAL === "1";
/** Pages can take a while to re-render after an action on staging. */
const SETTLE_MS = 45_000;
const PHONE = { width: 390, height: 844 };
const RUN = Date.now().toString(36);

test.skip(
  (!/:3443\b/.test(BASE) && !ALLOW_LOCAL) || !ADMIN || !EMPLOYEE || !DESK_HR || !PASSWORD,
  "help desk tests run against staging (:3443) with employee, HR Officer and admin logins",
);
test.use({ ignoreHTTPSErrors: true });
test.describe.configure({ mode: "serial", timeout: 180_000 });

async function signedIn(browser: Browser, email: string, viewport?: { width: number; height: number }): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE, ...(viewport ? { viewport } : {}) });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  return page;
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

const visible = (page: Page, selector: string) => page.locator(selector).filter({ visible: true });

async function openRequest(page: Page, input: { category: RegExp; subject: string; body: string }): Promise<string> {
  await page.goto("/help/new");
  const form = page.getByTestId("new-request-form").filter({ visible: true });
  await expect(form).toBeVisible();
  await form.getByRole("radio", { name: input.category }).check();
  await form.getByLabel("Subject").fill(input.subject);
  await form.getByLabel("Message").fill(input.body);
  // No attach button: attachments wait for malware scanning.
  await expect(form.getByRole("button", { name: /attach/i })).toHaveCount(0);
  await form.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL((url) => /^\/help\/(?!new$)[^/]+$/.test(url.pathname), { timeout: 30_000 });
  return new URL(page.url()).pathname.split("/").pop()!;
}

async function openOnDesk(page: Page, ticketId: string) {
  await page.goto(`/desk?desk=HR&ticket=${ticketId}`);
  const detail = page.getByTestId("ticket-detail").filter({ visible: true });
  await expect(detail).toBeVisible({ timeout: 20_000 });
  return detail;
}

// ── 1. Employee ↔ HR, reply vs internal note, resolve, confirm ──────────

const SUBJECT = `E2E employment letter ${RUN}`;
const REPLY = `E2E reply ${RUN}: monthly or annual salary?`;
const NOTE = `E2E internal note ${RUN}: needs the HR manager's signature`;
let ticketId = "";

test("help desk: employee opens an HR request from My requests", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  // Entry points: sidebar and the dashboard / profile card.
  await expect(visible(page, 'a[href="/help"]').first()).toBeVisible();
  ticketId = await openRequest(page, {
    category: /Letters & certificates/,
    subject: SUBJECT,
    body: "E2E: I need a job letter for my bank, addressed to whom it may concern.",
  });
  const detail = page.getByTestId("ticket-detail").filter({ visible: true });
  await expect(detail.getByTestId("ticket-subject")).toHaveText(SUBJECT);
  await expect(detail.getByTestId("ticket-status")).toHaveText("Sent");
  await expect(detail.getByText(/^HR-\d{4}-\d{4}/)).toBeVisible();
  await page.goto("/help");
  await expect(visible(page, `[data-ticket-id="${ticketId}"]`)).toBeVisible();
  await page.goto("/inbox?tab=waiting");
  await expect(visible(page, `[data-item-key="desk:${ticketId}"]`)).toBeVisible();
  await shot(page, "helpdesk-employee-my-requests-desktop");
  await page.context().close();
});

test("help desk: HR replies, then adds an internal note", async ({ browser }) => {
  const page = await signedIn(browser, DESK_HR);
  await page.goto("/desk?desk=HR");
  await expect(page.getByRole("heading", { name: "Help desk", exact: true })).toBeVisible();
  const row = visible(page, `[data-testid="desk-list"] [data-ticket-id="${ticketId}"]`);
  await expect(row).toBeVisible();
  await row.click();
  await page.waitForURL(/[?&]ticket=/);
  const detail = page.getByTestId("ticket-detail").filter({ visible: true });
  await expect(detail).toBeVisible({ timeout: 20_000 });
  await expect(detail.getByTestId("ticket-target").first()).toBeVisible();

  const composer = detail.getByTestId("desk-composer");
  await composer.getByLabel(/^Reply to/).fill(REPLY);
  await composer.getByRole("button", { name: "Send" }).click();
  await expect(detail.getByTestId("thread-reply").filter({ hasText: REPLY })).toBeVisible({ timeout: SETTLE_MS });

  await composer.getByRole("radio", { name: "Internal note" }).click();
  await expect(composer).toHaveAttribute("data-mode", "note");
  await composer.getByLabel("Internal note").fill(NOTE);
  await composer.getByRole("button", { name: "Add note" }).click();
  const note = detail.getByTestId("thread-note").filter({ hasText: NOTE });
  await expect(note).toBeVisible({ timeout: SETTLE_MS });
  await expect(note).toContainText("internal note · HR only");
  // Replying took the ticket: it is assigned to this HR officer now.
  await expect(detail.getByTestId("ticket-assignee")).not.toHaveValue("");
  await shot(page, "helpdesk-desk-split-desktop");
  await page.context().close();
});

test("help desk: employee sees the reply but never the internal note, and answers", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  await page.goto(`/help/${ticketId}`);
  const detail = page.getByTestId("ticket-detail").filter({ visible: true });
  await expect(detail.getByTestId("thread-reply").filter({ hasText: REPLY })).toBeVisible();
  await expect(page.getByText(NOTE)).toHaveCount(0);
  await expect(detail.getByTestId("thread-note")).toHaveCount(0);
  expect(await page.content()).not.toContain(`internal note ${RUN}`);
  await detail.getByTestId("requester-composer").getByLabel("Your reply").fill("E2E: Annual, please.");
  await detail.getByTestId("requester-composer").getByRole("button", { name: "Send" }).click();
  await expect(detail.getByTestId("thread-request").filter({ hasText: "Annual, please." })).toBeVisible({ timeout: SETTLE_MS });
  await page.context().close();
});

test("help desk: HR marks it resolved (confirm dialog)", async ({ browser }) => {
  const page = await signedIn(browser, DESK_HR);
  const detail = await openOnDesk(page, ticketId);
  await expect(detail.getByTestId("thread-request").filter({ hasText: "Annual, please." })).toBeVisible();
  await detail.getByRole("button", { name: "Mark resolved" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Mark resolved" }).click();
  await expect(detail.getByTestId("ticket-status")).toHaveText("Resolved", { timeout: SETTLE_MS });
  await page.context().close();
});

test("help desk: employee sees it in To do and confirms resolved; it closes", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  await page.goto("/inbox");
  await expect(visible(page, `[data-item-key="desk:${ticketId}"]`)).toBeVisible();
  await expect(page.getByTestId("inbox-unread-badge").filter({ visible: true })).toBeVisible({ timeout: 15_000 });
  await page.goto(`/help/${ticketId}`);
  const detail = page.getByTestId("ticket-detail").filter({ visible: true });
  await expect(detail.getByTestId("ticket-status")).toHaveText("Resolved · please confirm");
  await expect(detail.getByRole("button", { name: "Reopen" })).toBeVisible();
  await shot(page, "helpdesk-employee-resolved-desktop");
  await detail.getByRole("button", { name: "Confirm resolved" }).click();
  await expect(detail.getByTestId("ticket-status")).toHaveText("Closed", { timeout: SETTLE_MS });
  await expect(detail.getByTestId("requester-closed")).toBeVisible();
  await page.context().close();
});

test("help desk: phone — My requests, then the desk list → detail → back", async ({ browser }) => {
  const employee = await signedIn(browser, EMPLOYEE, PHONE);
  await employee.goto("/help");
  await expect(visible(employee, `[data-ticket-id="${ticketId}"]`)).toBeVisible();
  await shot(employee, "helpdesk-my-requests-phone");
  await employee.goto(`/help/${ticketId}`);
  await expect(employee.getByTestId("ticket-detail").filter({ visible: true })).toBeVisible();
  await shot(employee, "helpdesk-ticket-employee-phone");
  await employee.context().close();

  const hr = await signedIn(browser, DESK_HR, PHONE);
  await hr.goto("/desk?desk=HR&tab=resolved");
  const row = visible(hr, `[data-testid="desk-list"] [data-ticket-id="${ticketId}"]`);
  await expect(row).toBeVisible();
  await shot(hr, "helpdesk-desk-list-phone");
  await row.click();
  await hr.waitForURL(/[?&]ticket=/);
  await expect(hr.getByTestId("ticket-detail").filter({ visible: true })).toBeVisible({ timeout: 20_000 });
  await expect(visible(hr, '[data-testid="desk-list"]')).toHaveCount(0);
  await shot(hr, "helpdesk-desk-detail-phone");
  await hr.getByRole("link", { name: "Back to the desk" }).click();
  await expect(visible(hr, '[data-testid="desk-list"]')).toBeVisible();
  await hr.context().close();
});

// ── 2. Requester: delete before any reply, withdraw after ───────────────

test("delete: the employee deletes a request before any reply; it is gone for everyone", async ({ browser }) => {
  const employee = await signedIn(browser, EMPLOYEE);
  const id = await openRequest(employee, {
    category: /Leave question/,
    subject: `E2E delete me ${RUN}`,
    body: "E2E: sent by mistake.",
  });
  const detail = employee.getByTestId("ticket-detail").filter({ visible: true });
  await expect(detail.getByTestId("withdraw-request")).toHaveCount(0);
  await detail.getByTestId("delete-request").click();
  const dialog = employee.getByRole("dialog");
  await expect(dialog).toContainText("Nobody has replied yet; it will be removed completely");
  await dialog.getByRole("button", { name: "Delete request" }).click();
  await employee.waitForURL((url) => url.pathname === "/help", { timeout: SETTLE_MS });
  await expect(employee.getByTestId("request-deleted").filter({ visible: true })).toBeVisible();
  await expect(employee.locator(`[data-ticket-id="${id}"]`)).toHaveCount(0);
  await employee.goto(`/help/${id}`);
  await expect(employee.getByText("Request not found").filter({ visible: true })).toBeVisible();
  await employee.goto("/inbox?tab=waiting");
  await expect(employee.locator(`[data-item-key="desk:${id}"]`)).toHaveCount(0);
  await employee.context().close();

  const hr = await signedIn(browser, DESK_HR);
  for (const tab of ["open", "resolved"]) {
    await hr.goto(`/desk?desk=HR&tab=${tab}`);
    await expect(hr.getByTestId("desk-split").filter({ visible: true })).toBeVisible();
    await expect(hr.locator(`[data-ticket-id="${id}"]`)).toHaveCount(0);
  }
  await hr.goto(`/desk?desk=HR&ticket=${id}`);
  await expect(hr.getByText("Request not found").filter({ visible: true })).toBeVisible();
  await hr.goto("/inbox");
  await expect(hr.locator(`[data-item-key="desk:${id}"]`)).toHaveCount(0);
  await hr.context().close();
});

const WITHDRAW_SUBJECT = `E2E withdraw me ${RUN}`;
let withdrawId = "";

test("withdraw: once the desk replied, delete is refused (server) and no longer offered", async ({ browser }) => {
  const employee = await signedIn(browser, EMPLOYEE);
  withdrawId = await openRequest(employee, {
    category: /Personal details/,
    subject: WITHDRAW_SUBJECT,
    body: "E2E: please update my emergency contact.",
  });
  const stale = employee.getByTestId("ticket-detail").filter({ visible: true });
  // This page still shows Delete; HR replies before the employee clicks it.
  await expect(stale.getByTestId("delete-request")).toBeVisible();

  const hr = await signedIn(browser, DESK_HR);
  const desk = await openOnDesk(hr, withdrawId);
  await desk.getByTestId("desk-composer").getByLabel(/^Reply to/).fill(`E2E reply ${RUN}: who is the new contact?`);
  await desk.getByTestId("desk-composer").getByRole("button", { name: "Send" }).click();
  await expect(desk.getByTestId("thread-reply")).toBeVisible({ timeout: SETTLE_MS });
  await hr.context().close();

  // The stale button: the server refuses and the request stays.
  await stale.getByTestId("delete-request").click();
  await employee.getByRole("dialog").getByRole("button", { name: "Delete request" }).click();
  await expect(employee.getByText(/can no longer be deleted/).first()).toBeVisible({ timeout: SETTLE_MS });
  await employee.goto(`/help/${withdrawId}`);
  const detail = employee.getByTestId("ticket-detail").filter({ visible: true });
  await expect(detail.getByTestId("ticket-subject")).toHaveText(WITHDRAW_SUBJECT);
  await expect(detail.getByTestId("delete-request")).toHaveCount(0);
  await expect(detail.getByTestId("withdraw-request")).toBeVisible();
  await employee.goto("/help");
  await expect(employee.locator(`[data-ticket-id="${withdrawId}"]`).filter({ visible: true })).toBeVisible();
  await expect(employee.getByTestId("delete-request").filter({ visible: true })).toHaveCount(0);
  await employee.context().close();
});

test("withdraw: the employee withdraws with a reason; the desk sees it closed as withdrawn", async ({ browser }) => {
  const employee = await signedIn(browser, EMPLOYEE);
  await employee.goto(`/help/${withdrawId}`);
  const detail = employee.getByTestId("ticket-detail").filter({ visible: true });
  await detail.getByTestId("withdraw-request").click();
  await employee.getByLabel("Reason (optional)").fill("E2E: sorted it out myself.");
  await employee.getByRole("dialog").getByRole("button", { name: "Withdraw request" }).click();
  await expect(detail.getByTestId("ticket-status")).toHaveText("Withdrawn", { timeout: SETTLE_MS });
  await expect(detail.getByTestId("requester-closed")).toContainText("You withdrew this request");
  await expect(detail.getByTestId("requester-composer")).toHaveCount(0);
  await expect(detail.getByText(/Withdrawn by .* no longer needed/)).toBeVisible();
  await shot(employee, "helpdesk-withdrawn-employee-desktop");
  await employee.context().close();

  const hr = await signedIn(browser, DESK_HR);
  await hr.goto("/desk?desk=HR&tab=resolved");
  const row = visible(hr, `[data-testid="desk-list"] [data-ticket-id="${withdrawId}"]`);
  await expect(row).toBeVisible();
  await expect(row.getByTestId("ticket-status")).toHaveText("Withdrawn");
  await row.click();
  const desk = hr.getByTestId("ticket-detail").filter({ visible: true });
  await expect(desk.getByTestId("ticket-status")).toHaveText("Withdrawn", { timeout: 20_000 });
  await expect(desk.getByText(/Withdrawn by .* no longer needed/)).toBeVisible();
  await expect(desk.getByText("E2E: sorted it out myself.")).toBeVisible();
  // Read-only: no reply box on a closed request.
  await expect(desk.getByTestId("desk-composer")).toHaveCount(0);
  await shot(hr, "helpdesk-withdrawn-desk-desktop");
  await hr.context().close();
});

// ── 3. Confidential visibility ──────────────────────────────────────────

const SECRET = `E2E confidential concern ${RUN}`;
let confidentialId = "";

test("confidential: employee opens a grievance for the HR lead", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  await page.goto("/help/new");
  const form = page.getByTestId("new-request-form").filter({ visible: true });
  await form.getByRole("radio", { name: /Confidential: grievance/ }).check();
  await expect(form.getByTestId("confidential-notice")).toBeVisible();
  await expect(form.getByLabel("Who should handle it?")).toBeVisible();
  confidentialId = await openRequest(page, {
    category: /Confidential: grievance/,
    subject: SECRET,
    body: "E2E: a workplace concern for HR only.",
  });
  const detail = page.getByTestId("ticket-detail").filter({ visible: true });
  await expect(detail.getByTestId("ticket-confidential")).toBeVisible();
  await page.context().close();
});

test("confidential: the assigned HR Officer sees it, marked Restricted", async ({ browser }) => {
  const page = await signedIn(browser, DESK_HR);
  await page.goto("/desk?desk=HR&tab=mine");
  const row = visible(page, `[data-testid="desk-list"] [data-ticket-id="${confidentialId}"]`);
  await expect(row).toBeVisible();
  await expect(row.getByTestId("ticket-confidential")).toBeVisible();
  await row.click();
  const detail = page.getByTestId("ticket-detail").filter({ visible: true });
  await expect(detail.getByTestId("ticket-subject")).toHaveText(SECRET, { timeout: 20_000 });
  await shot(page, "helpdesk-confidential-handler-desktop");
  await page.context().close();
});

test("confidential: an administrator on the HR desk cannot see it anywhere", async ({ browser }) => {
  const page = await signedIn(browser, ADMIN);
  // The admin works the HR desk (non-confidential tickets)…
  await page.goto("/desk?desk=HR");
  await expect(page.getByRole("heading", { name: "Help desk", exact: true })).toBeVisible();
  for (const tab of ["open", "mine", "waiting", "resolved"]) {
    await page.goto(`/desk?desk=HR&tab=${tab}`);
    await expect(page.getByTestId("desk-split").filter({ visible: true })).toBeVisible();
    await expect(page.locator(`[data-ticket-id="${confidentialId}"]`)).toHaveCount(0);
  }
  await expect(page.getByText(SECRET)).toHaveCount(0);
  // …but not confidential ones: not by direct link, not on the requester page, not in the inbox.
  await page.goto(`/desk?desk=HR&ticket=${confidentialId}`);
  await expect(page.getByText("Request not found").filter({ visible: true })).toBeVisible();
  await expect(page.getByText(SECRET)).toHaveCount(0);
  await page.goto(`/help/${confidentialId}`);
  await expect(page.getByText("Request not found").filter({ visible: true })).toBeVisible();
  await expect(page.getByText(SECRET)).toHaveCount(0);
  for (const tab of ["todo", "waiting", "done"]) {
    await page.goto(`/inbox?tab=${tab}`);
    await expect(page.locator(`[data-item-key="desk:${confidentialId}"]`)).toHaveCount(0);
  }
  await page.context().close();
});
