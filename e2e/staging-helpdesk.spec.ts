import { expect, test, type Browser, type Locator, type Page } from "playwright/test";

/**
 * Help requests in the unified Messages, against STAGING ONLY (anonymised,
 * disposable data; the next refresh-staging.sh wipes it). Staging has no
 * SMTP, so emails stay in the outbox. run-e2e.sh passes:
 *   E2E_EMPLOYEE_EMAIL  — an employee-only account (the requester)
 *   E2E_DESK_HR_EMAIL   — an HR Officer: desk.hr.handle + desk.confidential
 *   E2E_ADMIN_EMAIL     — a system administrator: desk.hr.handle but NOT
 *                         desk.confidential (no automatic admin access)
 *
 *   1. Employee: New → Request help from HR → HR (Desk queue) replies and adds
 *      an internal note (never shown to the employee) → employee answers →
 *      HR resolves from the header → employee confirms → closed.
 *   2. Live: requester and handler both have the request open; each sees the
 *      other's message in under 5 s, and the requester never sees a note.
 *   3. Requester takes a request back: delete before any reply; after a desk
 *      reply delete is refused by the server → withdraw with a reason.
 *   4. Confidential: only the requester and the HR Officer; the administrator
 *      (HR desk, not confidential) sees it nowhere — list, link, version, inbox.
 *   5. Old /help and /desk links land on the same request in Messages.
 *
 * Saves the "after" screenshots (desktop 1440 and phone) for
 * docs/hr-rebuild/phase-f-communication/unified/.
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
/** The live-update promise: a message shows on the other side within this. */
const LIVE_MS = 5_000;
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const RUN = Date.now().toString(36);

test.skip(
  (!/:3443\b/.test(BASE) && !ALLOW_LOCAL) || !ADMIN || !EMPLOYEE || !DESK_HR || !PASSWORD,
  "help desk tests run against staging (:3443) with employee, HR Officer and admin logins",
);
test.use({ ignoreHTTPSErrors: true });
test.describe.configure({ mode: "serial", timeout: 180_000 });

async function signedIn(browser: Browser, email: string, viewport = DESKTOP): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE, viewport });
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
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

const visible = (page: Page, selector: string) => page.locator(selector).filter({ visible: true });

// The Messages views (All, Direct, My requests, Desk queue, Archived) sit
// behind the ⋯ menu beside the search box.
async function pickView(page: Page, id: string) {
  await visible(page, '[data-testid="messages-filter-menu"]').click();
  await visible(page, `[data-testid="messages-filter-${id}"]`).click();
}
const detailOf = (page: Page) => page.getByTestId("ticket-detail").filter({ visible: true });
const listRow = (page: Page, id: string) => visible(page, `[data-testid="messages-list"] [data-ticket-id="${id}"]`);

/** The number on the bell (0 when it shows none). */
async function bellCount(page: Page): Promise<number> {
  const badge = visible(page, '[data-testid="notification-bell-count"]');
  if ((await badge.count()) === 0) return 0;
  const text = (await badge.first().innerText()).trim();
  return text === "99+" ? 100 : Number(text);
}

/** Notifications about this request (from the bell's own endpoint). */
async function bellNotificationsFor(page: Page, requestId: string) {
  const state = (await (await page.request.get("/api/notifications/bell")).json()) as {
    notifications: { href?: string; read: boolean }[];
  };
  return state.notifications.filter((n) => n.href === `/messages/r/${requestId}`);
}

/** Stop the page's live poller (as if the tab were in the background). */
async function pauseLive(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

/** Open Messages → New; the menu opens only once the page has hydrated, so retry an early click. */
async function openNewMenu(page: Page, item: Locator) {
  await expect(async () => {
    if (!(await item.isVisible())) await visible(page, '[data-testid="messages-new"]').click();
    await expect(item).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: SETTLE_MS });
}

async function openRequest(page: Page, input: { desk?: "hr"; category: RegExp; subject: string; body: string }): Promise<string> {
  await page.goto("/messages");
  const item = page.getByTestId(`new-request-${input.desk ?? "hr"}`);
  await openNewMenu(page, item);
  await item.click();
  await page.waitForURL(/\/messages\/r\/new/);
  const form = page.getByTestId("new-request-form").filter({ visible: true });
  await expect(form).toBeVisible();
  await form.getByRole("radio", { name: input.category }).check();
  await form.getByLabel("Subject").fill(input.subject);
  await form.getByLabel("Message").fill(input.body);
  // No attach button: attachments wait for malware scanning.
  await expect(form.getByRole("button", { name: /attach/i })).toHaveCount(0);
  await form.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL((url) => /^\/messages\/r\/(?!new$)[^/]+$/.test(url.pathname), { timeout: 30_000 });
  return new URL(page.url()).pathname.split("/").pop()!;
}

async function openAsDesk(page: Page, ticketId: string) {
  await page.goto(`/messages/r/${ticketId}`);
  const detail = detailOf(page);
  await expect(detail).toBeVisible({ timeout: 20_000 });
  await expect(detail).toHaveAttribute("data-role", "handler");
  return detail;
}

// ── 1. Employee ↔ HR, reply vs internal note, resolve, confirm ──────────

const SUBJECT = `E2E employment letter ${RUN}`;
const REPLY = `E2E reply ${RUN}: monthly or annual salary?`;
const NOTE = `E2E internal note ${RUN}: needs the HR manager's signature`;
let ticketId = "";

test("unified: one Messages item replaces Help & requests and Help desk", async ({ browser }) => {
  const page = await signedIn(browser, DESK_HR);
  // The Home app's context panel carries Messages; Help/Desk never appear.
  const sidebar = page.locator("#ec-context-dock");
  await expect(sidebar.locator('a[href="/messages"]').filter({ visible: true })).toBeVisible({ timeout: 20_000 });
  await expect(sidebar.locator('a[href="/help"], a[href="/desk"]')).toHaveCount(0);
  await expect(sidebar.getByText("Help & requests")).toHaveCount(0);
  await expect(sidebar.getByText("Help desk", { exact: true })).toHaveCount(0);
  // One count: the payload's breakdown adds up to the Messages number.
  const counts = (await (await page.request.get("/api/nav-counts")).json()) as Record<string, number | null>;
  expect(counts.messages).not.toBeNull();
  expect(counts.messages).toBeGreaterThanOrEqual((counts.helpRequests ?? 0) + (counts.helpDesk ?? 0));
  await page.context().close();
});

test("help desk: employee opens an HR request from New → Request help", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  await page.goto("/messages");
  await openNewMenu(page, page.getByTestId("new-request-hr"));
  await expect(page.getByTestId("new-request-accounts")).toBeVisible();
  await expect(page.getByTestId("new-request-assets")).toBeVisible();
  await shot(page, "after-employee-new-menu-desktop");
  await page.keyboard.press("Escape");

  ticketId = await openRequest(page, {
    category: /Letters & certificates/,
    subject: SUBJECT,
    body: "E2E: I need a job letter for my bank, addressed to whom it may concern.",
  });
  const detail = detailOf(page);
  await expect(detail).toHaveAttribute("data-role", "requester");
  await expect(detail.getByTestId("ticket-subject")).toHaveText(SUBJECT);
  await expect(detail.getByTestId("ticket-status")).toHaveText("Sent");
  await expect(detail.getByTestId("request-sla-strip")).toContainText(/Request number HR-\d{4}-\d{4}/);
  await expect(detail.getByTestId("thread-opened")).toContainText("You opened this request");
  // In the one list, under All and My requests.
  await expect(listRow(page, ticketId)).toBeVisible({ timeout: SETTLE_MS });
  await pickView(page, "mine");
  await expect(listRow(page, ticketId)).toBeVisible();
  // "Direct" (only while direct messages are on) never lists requests.
  await visible(page, '[data-testid="messages-filter-menu"]').click();
  await expect(visible(page, '[data-testid="messages-filter-all"]')).toBeVisible();
  if ((await visible(page, '[data-testid="messages-filter-direct"]').count()) > 0) {
    await visible(page, '[data-testid="messages-filter-direct"]').click();
    await expect(listRow(page, ticketId)).toHaveCount(0);
  }
  await page.goto("/notifications?tab=waiting");
  await expect(visible(page, `[data-item-key="desk:${ticketId}"]`)).toBeVisible();
  await page.context().close();
});

test("help desk: HR finds it in the Desk queue, replies, then adds an internal note", async ({ browser }) => {
  const page = await signedIn(browser, DESK_HR);
  await page.goto("/messages?filter=queue&desk=HR");
  await expect(visible(page, '[data-testid="messages-filter-menu"]')).toHaveAttribute("data-filter", "queue");
  const row = listRow(page, ticketId);
  await expect(row).toBeVisible({ timeout: SETTLE_MS });
  await expect(row).toHaveAttribute("data-role", "handler");
  await expect(row.getByTestId("request-sla")).toBeVisible();
  await row.click();
  await page.waitForURL(new RegExp(`/messages/r/${ticketId}$`));
  const detail = detailOf(page);
  await expect(detail).toBeVisible({ timeout: 20_000 });
  await expect(detail.getByTestId("ticket-target").first()).toBeVisible();
  // Details panel beside the chat at 1440.
  await expect(detail.getByTestId("request-details")).toBeVisible();
  await expect(detail.getByTestId("ticket-assignee")).toBeVisible();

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
  await expect(note).toContainText("Internal note · HR only");
  // Replying took the ticket: it is assigned to this HR officer now.
  await expect(detail.getByTestId("ticket-assignee")).not.toHaveValue("");
  await expect(detail.getByTestId("thread-event").filter({ hasText: /Assigned to/ })).toBeVisible();
  await shot(page, "after-handler-request-desktop");
  await page.context().close();
});

test("help desk: employee sees the reply but never the internal note, and answers (Enter sends)", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  await page.goto(`/messages/r/${ticketId}`);
  const detail = detailOf(page);
  await expect(detail.getByTestId("thread-reply").filter({ hasText: REPLY })).toBeVisible();
  await expect(page.getByText(NOTE)).toHaveCount(0);
  await expect(detail.getByTestId("thread-note")).toHaveCount(0);
  expect(await page.content()).not.toContain(`internal note ${RUN}`);
  // Desk-only events (assignment) are not shown to the requester either.
  await expect(detail.getByTestId("thread-event").filter({ hasText: /Assigned to/ })).toHaveCount(0);
  const box = detail.getByTestId("requester-composer-body");
  await box.fill("E2E: Annual, please.");
  await box.press("Enter");
  await expect(detail.getByTestId("thread-request").filter({ hasText: "Annual, please." })).toBeVisible({ timeout: SETTLE_MS });
  await shot(page, "after-employee-request-desktop");
  await page.context().close();
});

test("help desk: HR resolves from the header (confirm dialog)", async ({ browser }) => {
  const page = await signedIn(browser, DESK_HR);
  const detail = await openAsDesk(page, ticketId);
  await expect(detail.getByTestId("thread-request").filter({ hasText: "Annual, please." })).toBeVisible();
  await detail.getByTestId("resolve-request-header").click();
  await page.getByRole("dialog").getByRole("button", { name: "Mark resolved" }).click();
  await expect(detail.locator("header").getByTestId("ticket-status")).toHaveText("Resolved", { timeout: SETTLE_MS });
  await page.context().close();
});

test("help desk: employee sees it in To do and confirms resolved; it closes", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  await page.goto("/notifications");
  await expect(visible(page, `[data-item-key="desk:${ticketId}"]`)).toBeVisible();
  await page.goto(`/messages/r/${ticketId}`);
  const detail = detailOf(page);
  await expect(detail.locator("header").getByTestId("ticket-status")).toHaveText("Resolved · please confirm");
  await expect(detail.getByRole("button", { name: "Reopen" })).toBeVisible();
  await detail.getByRole("button", { name: "Confirm resolved" }).click();
  await expect(detail.locator("header").getByTestId("ticket-status")).toHaveText("Closed", { timeout: SETTLE_MS });
  await expect(detail.getByTestId("requester-closed")).toBeVisible();
  await page.context().close();
});

// ── 2. Live, both ways ──────────────────────────────────────────────────

test("live: requester ↔ handler see each other's messages within 5 s; notes never reach the requester", async ({ browser }) => {
  const employee = await signedIn(browser, EMPLOYEE);
  const id = await openRequest(employee, {
    category: /Leave question/,
    subject: `E2E live ${RUN}`,
    body: "E2E: how many days can I carry over?",
  });
  const hr = await signedIn(browser, DESK_HR);
  const desk = await openAsDesk(hr, id);
  const mine = detailOf(employee);
  // Let both pages settle into their polling rhythm.
  await hr.waitForTimeout(3_000);
  const employeeBell = await bellCount(employee);
  const hrBell = await bellCount(hr);

  // Handler → requester.
  const toEmployee = `E2E live reply ${RUN}: up to 5 days.`;
  await desk.getByTestId("desk-composer-body").fill(toEmployee);
  let sentAt = Date.now();
  await desk.getByTestId("desk-composer-body").press("Enter");
  await expect(desk.getByTestId("thread-reply").filter({ hasText: toEmployee })).toBeVisible({ timeout: SETTLE_MS });
  sentAt = Date.now();
  await expect(mine.getByTestId("thread-reply").filter({ hasText: toEmployee })).toBeVisible({ timeout: LIVE_MS });
  const handlerToRequesterMs = Date.now() - sentAt;
  // The request is open on the requester's screen: the reply shows in the
  // chat — no pop-up, the bell does not go up, and its notification is read.
  await employee.waitForTimeout(4_000);
  await expect(visible(employee, '[data-testid="incoming-notification-toast"]')).toHaveCount(0);
  expect(await bellCount(employee)).toBeLessThanOrEqual(employeeBell);
  for (const n of await bellNotificationsFor(employee, id)) expect(n.read).toBe(true);

  // Requester → handler.
  const toDesk = `E2E live answer ${RUN}: thanks!`;
  await mine.getByTestId("requester-composer-body").fill(toDesk);
  await mine.getByTestId("requester-composer-body").press("Enter");
  await expect(mine.getByTestId("thread-request").filter({ hasText: toDesk })).toBeVisible({ timeout: SETTLE_MS });
  sentAt = Date.now();
  await expect(desk.getByTestId("thread-request").filter({ hasText: toDesk })).toBeVisible({ timeout: LIVE_MS });
  const requesterToHandlerMs = Date.now() - sentAt;
  // Same for the handler, who has it open.
  await hr.waitForTimeout(4_000);
  await expect(visible(hr, '[data-testid="incoming-notification-toast"]')).toHaveCount(0);
  expect(await bellCount(hr)).toBeLessThanOrEqual(hrBell);
  for (const n of await bellNotificationsFor(hr, id)) expect(n.read).toBe(true);

  // A note shows for the desk at once and never for the requester.
  const secret = `E2E live note ${RUN}`;
  await desk.getByTestId("desk-composer").getByRole("radio", { name: "Internal note" }).click();
  await desk.getByTestId("desk-composer-body").fill(secret);
  await desk.getByTestId("desk-composer").getByRole("button", { name: "Add note" }).click();
  await expect(desk.getByTestId("thread-note").filter({ hasText: secret })).toBeVisible({ timeout: SETTLE_MS });
  await employee.waitForTimeout(LIVE_MS + 1_000);
  expect(await employee.content()).not.toContain(secret);

  console.log(`live: handler→requester ${handlerToRequesterMs} ms, requester→handler ${requesterToHandlerMs} ms`);
  expect(handlerToRequesterMs).toBeLessThan(LIVE_MS);
  expect(requesterToHandlerMs).toBeLessThan(LIVE_MS);
  if (SHOTS) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(`${SHOTS}/helpdesk-live-latency.txt`, `handler->requester ${handlerToRequesterMs} ms\nrequester->handler ${requesterToHandlerMs} ms\n`);
  }
  await employee.context().close();
  await hr.context().close();
});

// ── Phone ───────────────────────────────────────────────────────────────

test("phone: list → request → back; the handler's details are a drawer", async ({ browser }) => {
  const employee = await signedIn(browser, EMPLOYEE, PHONE);
  await employee.goto("/messages?filter=mine");
  await expect(listRow(employee, ticketId)).toBeVisible({ timeout: SETTLE_MS });
  await shot(employee, "after-employee-list-phone");
  await listRow(employee, ticketId).click();
  await employee.waitForURL(new RegExp(`/messages/r/${ticketId}$`));
  await expect(detailOf(employee)).toBeVisible({ timeout: 20_000 });
  await expect(visible(employee, '[data-testid="messages-list"]')).toHaveCount(0);
  await shot(employee, "after-employee-request-phone");
  await employee.context().close();

  const hr = await signedIn(browser, DESK_HR, PHONE);
  await hr.goto("/messages?filter=queue&desk=HR&tab=resolved");
  const row = listRow(hr, ticketId);
  await expect(row).toBeVisible({ timeout: SETTLE_MS });
  await shot(hr, "after-handler-queue-phone");
  await row.click();
  await hr.waitForURL(new RegExp(`/messages/r/${ticketId}$`));
  const detail = detailOf(hr);
  await expect(detail).toBeVisible({ timeout: 20_000 });
  await expect(visible(hr, '[data-testid="messages-list"]')).toHaveCount(0);
  await shot(hr, "after-handler-request-phone");
  await detail.getByTestId("request-details-toggle").click();
  const drawer = hr.getByRole("dialog").filter({ visible: true });
  await expect(drawer.getByTestId("ticket-assignee")).toBeVisible();
  await shot(hr, "after-handler-details-drawer-phone");
  await hr.keyboard.press("Escape");
  await detail.getByRole("link", { name: "Back to messages" }).click();
  await expect(visible(hr, '[data-testid="messages-list"]')).toBeVisible({ timeout: SETTLE_MS });
  await hr.context().close();
});

// ── 3. Requester: delete before any reply, withdraw after ───────────────

test("delete: the employee deletes a request before any reply; it is gone for everyone", async ({ browser }) => {
  const employee = await signedIn(browser, EMPLOYEE);
  const id = await openRequest(employee, {
    category: /Leave question/,
    subject: `E2E delete me ${RUN}`,
    body: "E2E: sent by mistake.",
  });
  const detail = detailOf(employee);
  await expect(detail.getByTestId("withdraw-request")).toHaveCount(0);
  await detail.getByTestId("delete-request").click();
  const dialog = employee.getByRole("dialog");
  await expect(dialog).toContainText("Nobody has replied yet; it will be removed completely");
  await dialog.getByRole("button", { name: "Delete request" }).click();
  await employee.waitForURL((url) => url.pathname === "/messages", { timeout: SETTLE_MS });
  await expect(employee.getByTestId("request-deleted").filter({ visible: true })).toBeVisible();
  await expect(employee.locator(`[data-ticket-id="${id}"]`)).toHaveCount(0);
  await employee.goto(`/messages/r/${id}`);
  await expect(employee.getByText("Page not found", { exact: true }).filter({ visible: true })).toBeVisible({ timeout: SETTLE_MS });
  await employee.goto("/notifications?tab=waiting");
  await expect(employee.locator(`[data-item-key="desk:${id}"]`)).toHaveCount(0);
  await employee.context().close();

  const hr = await signedIn(browser, DESK_HR);
  for (const tab of ["open", "resolved"]) {
    await hr.goto(`/messages?filter=queue&desk=HR&tab=${tab}`);
    await expect(hr.getByTestId("messages-split").filter({ visible: true })).toBeVisible();
    await expect(hr.locator(`[data-ticket-id="${id}"]`)).toHaveCount(0);
  }
  expect((await hr.request.get(`/api/messages/version?request=${id}`)).status()).toBe(404);
  await hr.goto("/notifications");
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
  const stale = detailOf(employee);
  await expect(stale.getByTestId("delete-request")).toBeVisible();
  // Freeze this page (no live refresh) so its Delete button goes stale.
  await pauseLive(employee);

  const hr = await signedIn(browser, DESK_HR);
  const desk = await openAsDesk(hr, withdrawId);
  await desk.getByTestId("desk-composer").getByLabel(/^Reply to/).fill(`E2E reply ${RUN}: who is the new contact?`);
  await desk.getByTestId("desk-composer").getByRole("button", { name: "Send" }).click();
  await expect(desk.getByTestId("thread-reply")).toBeVisible({ timeout: SETTLE_MS });
  await hr.context().close();

  // The stale button: the server refuses and the request stays.
  await stale.getByTestId("delete-request").click();
  await employee.getByRole("dialog").getByRole("button", { name: "Delete request" }).click();
  await expect(employee.getByText(/can no longer be deleted/).first()).toBeVisible({ timeout: SETTLE_MS });
  await employee.goto(`/messages/r/${withdrawId}`);
  const detail = detailOf(employee);
  await expect(detail.getByTestId("ticket-subject")).toHaveText(WITHDRAW_SUBJECT);
  await expect(detail.getByTestId("delete-request")).toHaveCount(0);
  await expect(detail.getByTestId("withdraw-request")).toBeVisible();
  await employee.context().close();
});

test("withdraw: the employee withdraws with a reason; the desk sees it closed as withdrawn", async ({ browser }) => {
  const employee = await signedIn(browser, EMPLOYEE);
  await employee.goto(`/messages/r/${withdrawId}`);
  const detail = detailOf(employee);
  await detail.getByTestId("withdraw-request").click();
  await employee.getByLabel("Reason (optional)").fill("E2E: sorted it out myself.");
  await employee.getByRole("dialog").getByRole("button", { name: "Withdraw request" }).click();
  await expect(detail.locator("header").getByTestId("ticket-status")).toHaveText("Withdrawn", { timeout: SETTLE_MS });
  await expect(detail.getByTestId("requester-closed")).toContainText("You withdrew this request");
  await expect(detail.getByTestId("requester-composer")).toHaveCount(0);
  await expect(detail.getByText(/Withdrawn by .* no longer needed/)).toBeVisible();
  await employee.context().close();

  const hr = await signedIn(browser, DESK_HR);
  await hr.goto("/messages?filter=queue&desk=HR&tab=resolved");
  const row = listRow(hr, withdrawId);
  await expect(row).toBeVisible({ timeout: SETTLE_MS });
  await expect(row.getByTestId("ticket-status")).toHaveText("Withdrawn");
  await row.click();
  const desk = detailOf(hr);
  await expect(desk.locator("header").getByTestId("ticket-status")).toHaveText("Withdrawn", { timeout: 20_000 });
  await expect(desk.getByText(/Withdrawn by .* no longer needed/)).toBeVisible();
  await expect(desk.getByText("E2E: sorted it out myself.")).toBeVisible();
  // Read-only: no reply box on a closed request.
  await expect(desk.getByTestId("desk-composer")).toHaveCount(0);
  await hr.context().close();
});

// ── 4. Confidential visibility ──────────────────────────────────────────

const SECRET = `E2E confidential concern ${RUN}`;
let confidentialId = "";

test("confidential: employee opens a grievance for the HR lead", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  await page.goto("/messages/r/new?desk=HR");
  const form = page.getByTestId("new-request-form").filter({ visible: true });
  await form.getByRole("radio", { name: /Confidential: grievance/ }).check();
  await expect(form.getByTestId("confidential-notice")).toBeVisible();
  await expect(form.getByLabel("Who should handle it?")).toBeVisible();
  confidentialId = await openRequest(page, {
    category: /Confidential: grievance/,
    subject: SECRET,
    body: "E2E: a workplace concern for HR only.",
  });
  await expect(detailOf(page).getByTestId("ticket-confidential")).toBeVisible();
  await page.context().close();
});

test("confidential: the assigned HR Officer sees it, marked Restricted", async ({ browser }) => {
  const page = await signedIn(browser, DESK_HR);
  await page.goto("/messages?filter=queue&desk=HR&tab=mine");
  const row = listRow(page, confidentialId);
  await expect(row).toBeVisible({ timeout: SETTLE_MS });
  await expect(row).toContainText("Restricted");
  await row.click();
  const detail = detailOf(page);
  await expect(detail.getByTestId("ticket-subject")).toHaveText(SECRET, { timeout: 20_000 });
  await expect(detail.getByTestId("ticket-confidential")).toBeVisible();
  await page.context().close();
});

test("confidential: an administrator on the HR desk cannot see it anywhere", async ({ browser }) => {
  const page = await signedIn(browser, ADMIN);
  // The admin works the HR desk (non-confidential tickets)…
  await page.goto("/messages?filter=queue&desk=HR");
  await expect(page.getByTestId("messages-split").filter({ visible: true })).toBeVisible();
  for (const tab of ["open", "mine", "waiting", "resolved"]) {
    await visible(page, `[data-testid="desk-tab-${tab}"]`).click();
    await expect(page.locator(`[data-ticket-id="${confidentialId}"]`)).toHaveCount(0);
  }
  await pickView(page, "all");
  await expect(page.locator(`[data-ticket-id="${confidentialId}"]`)).toHaveCount(0);
  await visible(page, '[data-testid="messages-search"]').fill(RUN);
  await expect(page.locator(`[data-ticket-id="${confidentialId}"]`)).toHaveCount(0);
  await expect(page.getByText(SECRET)).toHaveCount(0);
  // …but not confidential ones: not by link, not in the list API, not via the live version, not in the inbox.
  await page.goto(`/messages/r/${confidentialId}`);
  await expect(page.getByText("Page not found", { exact: true }).filter({ visible: true })).toBeVisible({ timeout: SETTLE_MS });
  await expect(page.getByText(SECRET)).toHaveCount(0);
  expect((await page.request.get(`/api/messages/version?request=${confidentialId}`)).status()).toBe(404);
  const list = await (await page.request.get("/api/messages/inbox")).text();
  expect(list).not.toContain(confidentialId);
  expect(list).not.toContain(SECRET);
  for (const tab of ["todo", "waiting", "done"]) {
    await page.goto(`/notifications?tab=${tab}`);
    await expect(page.locator(`[data-item-key="desk:${confidentialId}"]`)).toHaveCount(0);
  }
  await page.context().close();
});

// ── 4b. Delete from my side (both parties, confidential included) ───────

test("delete from my side: the HR handler deletes the confidential request; the employee keeps it", async ({ browser }) => {
  const hr = await signedIn(browser, DESK_HR);
  const desk = await openAsDesk(hr, confidentialId);
  await desk.getByTestId("desk-composer").getByLabel(/^Reply to/).fill(`E2E reply ${RUN}: thank you, we will be in touch.`);
  await desk.getByTestId("desk-composer").getByRole("button", { name: "Send" }).click();
  await expect(desk.getByTestId("thread-reply")).toBeVisible({ timeout: SETTLE_MS });
  await desk.getByTestId("request-delete-for-me").click();
  await hr.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await hr.waitForURL((url) => url.pathname === "/messages", { timeout: SETTLE_MS });
  await shot(hr, "request-deleted-for-me-desk");
  await pickView(hr, "all");
  await expect(hr.locator(`[data-ticket-id="${confidentialId}"]`)).toHaveCount(0);
  // Still open, so it stays in the Desk queue: nothing is dropped.
  await hr.goto("/messages?filter=queue&desk=HR&tab=mine");
  await expect(listRow(hr, confidentialId)).toBeVisible({ timeout: SETTLE_MS });
  await hr.context().close();

  const employee = await signedIn(browser, EMPLOYEE);
  await employee.goto("/messages");
  await expect(listRow(employee, confidentialId)).toBeVisible({ timeout: SETTLE_MS });
  await employee.context().close();
});

test("delete from my side: the employee deletes the open request; it is withdrawn, gone for them, kept by HR", async ({ browser }) => {
  const employee = await signedIn(browser, EMPLOYEE);
  await employee.goto(`/messages/r/${confidentialId}`);
  const detail = detailOf(employee);
  await expect(detail.getByTestId("ticket-subject")).toHaveText(SECRET, { timeout: 20_000 });
  // The desk replied, so a full delete is no longer offered; deleting from my side is.
  await expect(detail.getByTestId("delete-request")).toHaveCount(0);
  await detail.getByTestId("request-delete-for-me").click();
  await employee.getByRole("dialog").getByRole("button", { name: "Withdraw and delete" }).click();
  await employee.waitForURL((url) => url.pathname === "/messages", { timeout: SETTLE_MS });
  for (const view of ["all", "mine", "archived"]) {
    await pickView(employee, view);
    await expect(employee.locator(`[data-ticket-id="${confidentialId}"]`)).toHaveCount(0);
  }
  await employee.context().close();

  const hr = await signedIn(browser, DESK_HR);
  await hr.goto("/messages?filter=queue&desk=HR&tab=resolved");
  const row = listRow(hr, confidentialId);
  await expect(row).toBeVisible({ timeout: SETTLE_MS });
  await expect(row.getByTestId("ticket-status")).toHaveText("Withdrawn");
  await hr.context().close();
});

// ── 5. Old links ────────────────────────────────────────────────────────

test("old /help and /desk links land on the same place in Messages", async ({ browser }) => {
  const page = await signedIn(browser, DESK_HR);
  await page.goto(`/desk?desk=HR&ticket=${ticketId}`);
  await page.waitForURL(new RegExp(`/messages/r/${ticketId}`));
  await expect(detailOf(page).getByTestId("ticket-subject")).toHaveText(SUBJECT);
  await page.goto("/desk?desk=HR&tab=resolved");
  await page.waitForURL(/\/messages\?filter=queue&desk=HR&tab=resolved/);
  await expect(listRow(page, ticketId)).toBeVisible({ timeout: SETTLE_MS });
  // The list opens its first row by itself; a page load started during that is cancelled.
  await page.waitForURL(/\/messages\/r\//, { timeout: SETTLE_MS });
  await page.goto("/help");
  await page.waitForURL(/\/messages\?filter=mine/);
  await page.goto("/help/new?desk=ASSETS");
  await page.waitForURL(/\/messages\/r\/new\?desk=ASSETS/);
  await expect(page.getByTestId("new-request-form").filter({ visible: true })).toBeVisible();
  const redirect = await page.request.get(`/help/${ticketId}`, { maxRedirects: 0 });
  expect(redirect.status()).toBe(307);
  expect(redirect.headers().location).toContain(`/messages/r/${ticketId}`);
  await page.goto("/desk/settings");
  await page.waitForURL(/\/settings\/help-desk/);
  await page.context().close();
});
