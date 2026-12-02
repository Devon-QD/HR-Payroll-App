import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Notifications and archive, against STAGING ONLY (disposable data). Runs
 * after staging-messages.spec.ts, which switches direct messages on.
 *
 *   1. No pop-up while the chat is open: B has the conversation open; A
 *      writes → it shows in B's chat, no toast, the bell does not go up, and
 *      the notification exists and is read. With the chat closed: a toast
 *      and the bell, as before.
 *   2. Archive / Unarchive / Delete for each kind: a conversation, a help
 *      request (my view only; the desk is unaffected) and notifications,
 *      with bulk select and a confirmation before deleting.
 *   3. /messages on desktop opens the newest item; on a phone the list.
 *
 * The /inbox → To do redirect and approving there are covered in
 * staging-communication.spec.ts.
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const A = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const B = process.env.E2E_APPROVER_EMAIL ?? "";
const A_NAME = process.env.E2E_EMPLOYEE_NAME ?? "";
const B_NAME = process.env.E2E_APPROVER_NAME ?? "";
const DESK_HR = process.env.E2E_DESK_HR_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const ALLOW_LOCAL = process.env.E2E_ALLOW_LOCAL === "1";
const SETTLE_MS = 45_000;
/** The bell polls every 20 s; a pop-up shows within one poll. */
const BELL_MS = 30_000;
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const RUN = Date.now().toString(36);

test.skip(
  (!/:3443\b/.test(BASE) && !ALLOW_LOCAL) || !A || !B || !B_NAME || !PASSWORD,
  "notification tests run against staging (:3443) with two staff logins",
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
const pane = (page: Page) => page.getByTestId("conversation-pane").filter({ visible: true });
const toasts = (page: Page) => visible(page, '[data-testid="incoming-notification-toast"]');

async function bellCount(page: Page): Promise<number> {
  const badge = visible(page, '[data-testid="notification-bell-count"]');
  if ((await badge.count()) === 0) return 0;
  const text = (await badge.first().innerText()).trim();
  return text === "99+" ? 100 : Number(text);
}

type BellState = { notifications: { id: string; title: string; href?: string; read: boolean; createdAt: string }[] };
async function bell(page: Page): Promise<BellState> {
  return (await (await page.request.get("/api/notifications/bell")).json()) as BellState;
}

async function send(page: Page, conversationId: string, body: string) {
  const response = await page.request.post(`/api/messages/conversations/${conversationId}/messages`, { data: { body } });
  expect(response.status()).toBe(201);
}

let conversationId = "";

test("setup: A starts a conversation with B", async ({ browser }) => {
  const a = await signedIn(browser, A);
  const people = (await (await a.request.get(`/api/messages/people?q=${encodeURIComponent(B_NAME.split(" ").at(-1)!)}`)).json()) as {
    people: { userId: string; name: string }[];
  };
  const b = people.people.find((p) => p.name === B_NAME) ?? people.people[0];
  expect(b, "B is someone A may message").toBeTruthy();
  const started = await a.request.post("/api/messages/conversations", {
    data: { participantUserIds: [b!.userId], body: `E2E ${RUN}: hello from A` },
  });
  expect(started.ok()).toBe(true);
  conversationId = ((await started.json()) as { conversationId: string }).conversationId;
  expect(conversationId).toBeTruthy();
  await a.context().close();
});

// ── 1. No pop-up while the chat is open ─────────────────────────────────

test("open chat: a new message shows in the chat — no pop-up, the bell does not go up, the notification is read", async ({ browser }) => {
  const a = await signedIn(browser, A);
  const b = await signedIn(browser, B);
  await b.goto(`/messages/${conversationId}`);
  await expect(pane(b)).toBeVisible({ timeout: SETTLE_MS });
  // Let the page read what is there and settle into its polling rhythm.
  await b.waitForTimeout(4_000);
  const before = await bellCount(b);
  const startedAt = Date.now();

  const text = `E2E ${RUN}: while you are looking`;
  await send(a, conversationId, text);
  await expect(pane(b).getByTestId("message-body").filter({ hasText: text })).toBeVisible({ timeout: 5_000 });
  // Give the bell a full poll (20 s) to have its say: still quiet.
  const quietUntil = Date.now() + 22_000;
  while (Date.now() < quietUntil) {
    await expect(toasts(b)).toHaveCount(0);
    expect(await bellCount(b)).toBeLessThanOrEqual(before);
    await b.waitForTimeout(1_000);
  }
  await shot(b, "open-chat-no-popup-desktop");

  // The notification was still created — and is read, so history is consistent.
  const nudges = (await bell(b)).notifications.filter(
    (n) => n.href === `/messages/${conversationId}` && Date.parse(n.createdAt) >= startedAt - 5_000,
  );
  expect(nudges.length, "a notification was created for the new message").toBeGreaterThan(0);
  for (const n of nudges) expect(n.read).toBe(true);
  console.log(`open chat: ${nudges.length} notification(s), all read; bell ${before} → ${await bellCount(b)}`);
  await a.context().close();
  await b.context().close();
});

test("closed chat: a new message pops up and goes on the bell, as before", async ({ browser }) => {
  const a = await signedIn(browser, A);
  const b = await signedIn(browser, B);
  await b.goto("/");
  await b.waitForTimeout(3_000);
  const before = await bellCount(b);

  const text = `E2E ${RUN}: while you are elsewhere`;
  await send(a, conversationId, text);
  const toast = toasts(b).filter({ hasText: A_NAME ? `New message from ${A_NAME}` : "New message from" });
  await expect(toast).toBeVisible({ timeout: BELL_MS });
  await expect.poll(() => bellCount(b), { timeout: BELL_MS }).toBeGreaterThan(before);
  await shot(b, "closed-chat-popup-desktop");

  // Opening another conversation is "not open" for this one either: it was
  // announced; reading it now clears it.
  await b.goto(`/messages/${conversationId}`);
  await expect(pane(b).getByTestId("message-body").filter({ hasText: text })).toBeVisible({ timeout: SETTLE_MS });
  await a.context().close();
  await b.context().close();
});

// ── 2. Archive, unarchive, delete ───────────────────────────────────────

test("archive: a conversation moves to Archived and back, for me only", async ({ browser }) => {
  const b = await signedIn(browser, B);
  await b.goto(`/messages/${conversationId}`);
  await expect(pane(b)).toBeVisible({ timeout: SETTLE_MS });
  await pane(b).getByTestId("item-archive").click();
  await b.waitForURL((url) => !url.pathname.endsWith(conversationId), { timeout: SETTLE_MS });
  const row = (page: Page) => visible(page, `[data-testid="messages-list"] [data-conversation-id="${conversationId}"]`);
  await visible(b, '[data-testid="messages-filter-all"]').click();
  await expect(row(b)).toHaveCount(0, { timeout: SETTLE_MS });
  await visible(b, '[data-testid="messages-filter-archived"]').click();
  await expect(row(b)).toBeVisible({ timeout: SETTLE_MS });
  await shot(b, "archive-conversation-archived-desktop");

  // A still has it in their list.
  const a = await signedIn(browser, A);
  const list = (await (await a.request.get("/api/messages/inbox")).json()) as { rows: { id: string; archived: boolean }[] };
  expect(list.rows.find((r) => r.id === conversationId)?.archived).toBe(false);

  // Something new brings it back for B.
  await send(a, conversationId, `E2E ${RUN}: one more thing`);
  await expect
    .poll(
      async () => {
        const mine = (await (await b.request.get("/api/messages/inbox")).json()) as { rows: { id: string; archived: boolean }[] };
        return mine.rows.find((r) => r.id === conversationId)?.archived;
      },
      { timeout: SETTLE_MS },
    )
    .toBe(false);

  // Bulk: select it under All, archive, then unarchive from Archived.
  await b.goto("/messages");
  await visible(b, '[data-testid="messages-filter-direct"]').click();
  await visible(b, '[data-testid="messages-select"]').click();
  await row(b).click();
  await expect(visible(b, '[data-testid="bulk-count"]')).toHaveText("1 selected");
  await shot(b, "bulk-select-messages-desktop");
  await visible(b, '[data-testid="bulk-archive"]').click();
  await expect(row(b)).toHaveCount(0, { timeout: SETTLE_MS });
  await visible(b, '[data-testid="messages-filter-archived"]').click();
  await expect(row(b)).toBeVisible({ timeout: SETTLE_MS });
  await visible(b, '[data-testid="messages-select"]').click();
  await row(b).click();
  await visible(b, '[data-testid="bulk-unarchive"]').click();
  await expect(row(b)).toHaveCount(0, { timeout: SETTLE_MS });
  await visible(b, '[data-testid="messages-filter-direct"]').click();
  await expect(row(b)).toBeVisible({ timeout: SETTLE_MS });
  await a.context().close();
  await b.context().close();
});

test("delete: bulk delete asks first, then removes the conversation for me only", async ({ browser }) => {
  const b = await signedIn(browser, B);
  await b.goto("/messages");
  await visible(b, '[data-testid="messages-filter-direct"]').click();
  const row = visible(b, `[data-testid="messages-list"] [data-conversation-id="${conversationId}"]`);
  await expect(row).toBeVisible({ timeout: SETTLE_MS });
  await visible(b, '[data-testid="messages-select"]').click();
  await row.click();
  await visible(b, '[data-testid="bulk-delete"]').click();
  const dialog = b.getByRole("dialog").filter({ visible: true });
  await expect(dialog).toContainText("deleted for you only");
  await shot(b, "bulk-delete-confirm-desktop");
  // Cancel first: nothing happens.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(row).toBeVisible();
  await visible(b, '[data-testid="bulk-delete"]').click();
  await b.getByRole("dialog").filter({ visible: true }).getByRole("button", { name: "Delete" }).click();
  await expect(row).toHaveCount(0, { timeout: SETTLE_MS });
  expect((await b.request.get(`/api/messages/conversations/${conversationId}`)).status()).toBe(404);

  // A keeps theirs.
  const a = await signedIn(browser, A);
  expect((await a.request.get(`/api/messages/conversations/${conversationId}`)).status()).toBe(200);
  await a.context().close();
  await b.context().close();
});

test("archive: a help request is hidden in my view only; the desk still has it; delete works before any reply", async ({ browser }) => {
  test.skip(!DESK_HR, "Set E2E_DESK_HR_EMAIL");
  const a = await signedIn(browser, A);
  await a.goto("/messages/r/new?desk=HR");
  const form = a.getByTestId("new-request-form").filter({ visible: true });
  await expect(form).toBeVisible({ timeout: SETTLE_MS });
  await form.getByRole("radio", { name: /Leave question/ }).check();
  const subject = `E2E archive me ${RUN}`;
  await form.getByLabel("Subject").fill(subject);
  await form.getByLabel("Message").fill("E2E: please ignore, testing archive.");
  await form.getByRole("button", { name: "Send request" }).click();
  await a.waitForURL((url) => /^\/messages\/r\/(?!new$)[^/]+$/.test(url.pathname), { timeout: 30_000 });
  const requestId = new URL(a.url()).pathname.split("/").pop()!;
  const row = (page: Page) => visible(page, `[data-testid="messages-list"] [data-ticket-id="${requestId}"]`);

  // Archive from the request's header.
  await visible(a, '[data-testid="item-archive"]').click();
  await a.waitForURL((url) => !url.pathname.endsWith(requestId), { timeout: SETTLE_MS });
  await visible(a, '[data-testid="messages-filter-mine"]').click();
  await expect(row(a)).toHaveCount(0, { timeout: SETTLE_MS });
  await visible(a, '[data-testid="messages-filter-archived"]').click();
  await expect(row(a)).toBeVisible({ timeout: SETTLE_MS });

  // The desk is unaffected: still in the HR queue, not archived there.
  const hr = await signedIn(browser, DESK_HR);
  const queue = (await (await hr.request.get("/api/messages/inbox")).json()) as { rows: { id: string; role?: string; archived: boolean }[] };
  expect(queue.rows.find((r) => r.id === requestId)).toMatchObject({ role: "handler", archived: false });
  await hr.context().close();

  // Unarchive from the header, then delete it (no desk reply yet) in bulk.
  await a.goto(`/messages/r/${requestId}`);
  await visible(a, '[data-testid="item-unarchive"]').click();
  await expect(visible(a, '[data-testid="item-archive"]')).toBeVisible({ timeout: SETTLE_MS });
  await a.goto("/messages");
  await visible(a, '[data-testid="messages-filter-mine"]').click();
  await expect(row(a)).toBeVisible({ timeout: SETTLE_MS });
  await visible(a, '[data-testid="messages-select"]').click();
  await row(a).click();
  await visible(a, '[data-testid="bulk-delete"]').click();
  await a.getByRole("dialog").filter({ visible: true }).getByRole("button", { name: "Delete" }).click();
  await expect(row(a)).toHaveCount(0, { timeout: SETTLE_MS });
  await a.goto(`/messages/r/${requestId}`);
  await expect(a.getByText("Page not found", { exact: true }).filter({ visible: true })).toBeVisible({ timeout: SETTLE_MS });
  await a.context().close();
});

test("archive: notifications — archive, find under Archived, unarchive, delete (with confirmation)", async ({ browser }) => {
  const b = await signedIn(browser, B);
  await b.goto("/notifications?view=notifications");
  await expect(b.getByTestId("notifications-tab-notifications").filter({ visible: true })).toHaveAttribute("aria-current", "page");
  const rows = visible(b, '[data-testid="notification-list"] [data-testid="notification-row"]');
  await expect(rows.first()).toBeVisible({ timeout: SETTLE_MS });
  const id = (await rows.first().getAttribute("data-notification-id"))!;
  const row = (page: Page) => visible(page, `[data-testid="notification-row"][data-notification-id="${id}"]`);

  await visible(b, '[data-testid="notifications-select"]').click();
  await row(b).click();
  await expect(visible(b, '[data-testid="bulk-count"]')).toHaveText("1 selected");
  await shot(b, "notifications-bulk-select-desktop");
  await visible(b, '[data-testid="bulk-archive"]').click();
  await expect(row(b)).toHaveCount(0, { timeout: SETTLE_MS });
  // Archived ones leave the bell's list too.
  expect((await bell(b)).notifications.some((n) => n.id === id)).toBe(false);

  await b.goto("/notifications?view=notifications&archived=1");
  await expect(row(b)).toBeVisible({ timeout: SETTLE_MS });
  await shot(b, "notifications-archived-desktop");
  await visible(b, '[data-testid="notifications-select"]').click();
  await row(b).click();
  await visible(b, '[data-testid="bulk-unarchive"]').click();
  await expect(row(b)).toHaveCount(0, { timeout: SETTLE_MS });

  await b.goto("/notifications?view=notifications");
  await expect(row(b)).toBeVisible({ timeout: SETTLE_MS });
  await visible(b, '[data-testid="notifications-select"]').click();
  await row(b).click();
  await visible(b, '[data-testid="bulk-delete"]').click();
  const dialog = b.getByRole("dialog").filter({ visible: true });
  await expect(dialog).toContainText("removed from your list");
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(row(b)).toHaveCount(0, { timeout: SETTLE_MS });
  await b.goto("/notifications?view=notifications&archived=1");
  await expect(row(b)).toHaveCount(0);
  await b.context().close();
});

// ── 3. Landing ──────────────────────────────────────────────────────────

test("landing: /messages opens the newest item on desktop; the list first on a phone", async ({ browser }) => {
  const a = await signedIn(browser, A);
  const list = (await (await a.request.get("/api/messages/inbox")).json()) as { rows: { id: string; href: string; archived: boolean }[] };
  const newest = list.rows.find((r) => !r.archived);
  test.skip(!newest, "A has nothing in Messages");
  await a.goto("/messages");
  await a.waitForURL((url) => url.pathname === newest!.href, { timeout: SETTLE_MS });
  await expect(visible(a, '[data-testid="messages-list"]')).toBeVisible();
  await shot(a, "messages-landing-desktop");
  await a.context().close();

  const phone = await signedIn(browser, A, PHONE);
  await phone.goto("/messages");
  await expect(visible(phone, '[data-testid="messages-list"]')).toBeVisible({ timeout: SETTLE_MS });
  await phone.waitForTimeout(2_000);
  expect(new URL(phone.url()).pathname).toBe("/messages");
  await shot(phone, "messages-landing-phone");
  await phone.context().close();
});
