import { writeFileSync } from "node:fs";

import { expect, test, type Browser, type Locator, type Page } from "playwright/test";

/**
 * Direct messages against STAGING ONLY (anonymised, disposable data; the
 * next refresh-staging.sh wipes it). run-e2e.sh passes the admin, an
 * employee (A), the employee's approver (B) and their display names.
 *
 *   0. Admin switches Messages on (Settings → Direct messages). Staging only:
 *      production stays off until the HTTPS cut-over.
 *   1. A messages B → B sees the unread badge, reads and replies
 *      (Enter sends, Shift+Enter is a new line) → A sees the reply and "seen".
 *   2. A deletes a message → tombstone.
 *   3. An administrator who is not a participant gets not-found for the
 *      conversation page and 404 from every API on it.
 *   4. Phone: list → conversation → back.
 * Saves the conversation id for staging-messages-delete.spec.ts (phase 2:
 * deleting an old message and the conversation; run-e2e.sh runs it).
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const A = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const B = process.env.E2E_APPROVER_EMAIL ?? "";
const B_NAME = process.env.E2E_APPROVER_NAME ?? "";
const A_NAME = process.env.E2E_EMPLOYEE_NAME ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const ALLOW_LOCAL = process.env.E2E_ALLOW_LOCAL === "1";
const SETTLE_MS = 45_000;
const PHONE = { width: 390, height: 844 };

test.skip(
  (!/:3443\b/.test(BASE) && !ALLOW_LOCAL) || !ADMIN || !A || !B || !B_NAME || !PASSWORD,
  "messages tests run against staging (:3443) with admin, employee and approver logins",
);
test.skip(ADMIN === A || ADMIN === B, "the admin must not be one of the two participants");
test.use({ ignoreHTTPSErrors: true });
test.describe.configure({ mode: "serial", timeout: 180_000 });

/** Open Messages → New; the menu opens only once the page has hydrated, so retry an early click. */
async function openNewMenu(page: Page, item: Locator) {
  await expect(async () => {
    if (!(await item.isVisible())) await page.getByTestId("messages-new").filter({ visible: true }).click();
    await expect(item).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: SETTLE_MS });
}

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
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

const RUN = Date.now().toString(36);
const FIRST = `E2E ${RUN}: is the onboarding pack for Monday's starter ready? I need the bank form before cut-off.`;
const REPLY_1 = `E2E ${RUN} reply: yes, it's in their record under Documents.`;
const REPLY_2 = `The bank form is the second page (${RUN}).`;
const TO_DELETE = `E2E ${RUN}: sent by mistake`;
let conversationId = "";

const pane = (page: Page) => page.getByTestId("conversation-pane").filter({ visible: true });
const bodies = (page: Page) => pane(page).getByTestId("message-body");

test("messages: off until an administrator switches it on (staging only)", async ({ browser }) => {
  const admin = await signedIn(browser, ADMIN);
  const before = await admin.request.get("/api/messages/badge");
  if (before.status() === 404) {
    // Off: Messages still holds help requests, but "Message a person" is not offered.
    await admin.goto("/messages");
    await openNewMenu(admin, admin.getByTestId("new-request-hr"));
    await expect(admin.getByTestId("new-message-person")).toHaveCount(0);
    await admin.keyboard.press("Escape");
  }
  await admin.goto("/administration/messages");
  const form = admin.getByTestId("messages-settings-form").filter({ visible: true });
  await expect(form).toBeVisible();
  const toggle = form.getByRole("checkbox");
  await expect(toggle).toBeEnabled();
  await toggle.check();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(admin.getByTestId("messages-status").filter({ visible: true })).toHaveText("On", { timeout: SETTLE_MS });
  await shot(admin, "messages-settings-desktop");
  expect((await admin.request.get("/api/messages/badge")).status()).toBe(200);
  await admin.context().close();
});

test("messages: A messages B", async ({ browser }) => {
  const page = await signedIn(browser, A);
  await page.goto("/messages");
  await expect(page.locator('#ec-context-dock a[href="/messages"]').filter({ visible: true })).toBeVisible({ timeout: 20_000 });
  await openNewMenu(page, page.getByTestId("new-message-person"));
  await page.getByTestId("new-message-person").click();
  const dialog = page.getByRole("dialog").filter({ visible: true });
  await dialog.getByTestId("new-conversation-search").fill(B_NAME.split(" ").at(-1)!);
  await dialog.getByRole("button", { name: new RegExp(`^${B_NAME.split(" ")[0]}`) }).first().click();
  await dialog.getByTestId("new-conversation-body").fill(FIRST);
  await dialog.getByTestId("new-conversation-send").click();
  await page.waitForURL(/\/messages\/[0-9a-f-]{36}$/, { timeout: SETTLE_MS });
  conversationId = new URL(page.url()).pathname.split("/").pop()!;
  if (SHOTS) writeFileSync(`${SHOTS}/messages-conversation-id.txt`, conversationId);
  await expect(pane(page)).toBeVisible({ timeout: SETTLE_MS });
  await expect(pane(page).getByTestId("conversation-lock")).toHaveText("Only the 2 of you can read this conversation");
  await expect(bodies(page).filter({ hasText: FIRST })).toBeVisible();
  await page.context().close();
});

test("messages: B sees the unread badge, reads and replies", async ({ browser }) => {
  const page = await signedIn(browser, B);
  await page.goto("/");
  await expect(page.getByTestId("messages-unread-badge").filter({ visible: true })).toBeVisible({ timeout: 20_000 });
  // Unread before B opens Messages (on desktop, Messages opens the newest
  // conversation at once, which reads it).
  const listed = (await (await page.request.get("/api/messages/inbox")).json()) as { rows: { id: string; unread: number }[] };
  expect(listed.rows.find((r) => r.id === conversationId)?.unread).toBeGreaterThan(0);
  await page.goto("/messages");
  const row = page.locator(`a[data-conversation-id="${conversationId}"]`).filter({ visible: true });
  await expect(row).toBeVisible();
  if (A_NAME) await expect(row).toContainText(A_NAME);
  // The newest conversation opens by itself on desktop.
  await page.waitForURL(new RegExp(`/messages/${conversationId}$`), { timeout: SETTLE_MS });
  await shot(page, "messages-landing-opens-newest-desktop");
  await expect(bodies(page).filter({ hasText: FIRST })).toBeVisible({ timeout: SETTLE_MS });

  const composer = pane(page).getByTestId("message-composer");
  await composer.fill(REPLY_1);
  await composer.press("Enter");
  await expect(bodies(page).filter({ hasText: REPLY_1 })).toBeVisible({ timeout: SETTLE_MS });
  // Shift+Enter is a new line inside one message; Enter sends it.
  await composer.pressSequentially("Two lines:");
  await composer.press("Shift+Enter");
  await composer.pressSequentially(REPLY_2);
  await composer.press("Enter");
  const twoLines = bodies(page).filter({ hasText: REPLY_2 });
  await expect(twoLines).toBeVisible({ timeout: SETTLE_MS });
  expect(await twoLines.innerText()).toBe(`Two lines:\n${REPLY_2}`);
  // Read: the conversation's count clears, and the sidebar's Messages count
  // no longer includes it (what is left is help requests / desk work).
  await expect(row.getByTestId("conversation-unread")).toHaveCount(0, { timeout: SETTLE_MS });
  await expect
    .poll(async () => {
      const c = (await (await page.request.get("/api/nav-counts")).json()) as Record<string, number | null>;
      return (c.messages ?? 0) - (c.helpRequests ?? 0) - (c.helpDesk ?? 0);
    }, { timeout: SETTLE_MS })
    .toBe(0);
  await shot(page, "messages-conversation-desktop");
  await page.context().close();
});

test("messages: A sees the reply and 'seen'; deletes a message", async ({ browser }) => {
  const page = await signedIn(browser, A);
  await page.goto(`/messages/${conversationId}`);
  await expect(bodies(page).filter({ hasText: REPLY_1 })).toBeVisible({ timeout: SETTLE_MS });
  await expect(pane(page).getByTestId("message-seen")).toHaveText(/seen/);

  const composer = pane(page).getByTestId("message-composer");
  await composer.fill(TO_DELETE);
  await composer.press("Enter");
  const mine = pane(page).locator('[data-mine="true"]').filter({ hasText: TO_DELETE });
  await expect(mine).toBeVisible({ timeout: SETTLE_MS });
  await mine.getByRole("button", { name: "Delete message" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(bodies(page).filter({ hasText: TO_DELETE })).toHaveCount(0, { timeout: SETTLE_MS });
  await expect(bodies(page).filter({ hasText: "Message deleted" }).last()).toBeVisible();
  await shot(page, "messages-conversation-a-desktop");
  await page.context().close();
});

test("messages: live — A sees B's new message, the 'seen' marker and a deletion without reloading", async ({ browser }) => {
  const a = await signedIn(browser, A);
  const b = await signedIn(browser, B);
  await a.goto(`/messages/${conversationId}`);
  await expect(pane(a)).toBeVisible({ timeout: SETTLE_MS });
  const url = a.url();

  // B writes (through the API, as B's own browser would).
  const LIVE = `E2E ${RUN} live: are you still there?`;
  const sent = await b.request.post(`/api/messages/conversations/${conversationId}/messages`, { data: { body: LIVE } });
  expect(sent.status()).toBe(201);
  const { messageId } = (await sent.json()) as { messageId: string };
  const started = Date.now();
  await expect(bodies(a).filter({ hasText: LIVE })).toBeVisible({ timeout: 10_000 });
  const arrivedMs = Date.now() - started;

  // A replies; B reading it shows "seen" on A's screen.
  const composer = pane(a).getByTestId("message-composer");
  await composer.fill(`E2E ${RUN} live reply`);
  await composer.press("Enter");
  await expect(bodies(a).filter({ hasText: `E2E ${RUN} live reply` })).toBeVisible({ timeout: SETTLE_MS });
  await expect(pane(a).getByTestId("message-seen")).toHaveCount(0, { timeout: 10_000 });
  expect((await b.request.post(`/api/messages/conversations/${conversationId}/read`, { data: {} })).status()).toBe(200);
  await expect(pane(a).getByTestId("message-seen")).toHaveText(/seen/, { timeout: 10_000 });

  // B deletes their message: A sees the tombstone.
  expect((await b.request.delete(`/api/messages/conversations/${conversationId}/messages/${messageId}`)).status()).toBe(200);
  await expect(pane(a).locator(`[data-message-id="${messageId}"]`).getByTestId("message-body")).toHaveText("Message deleted", {
    timeout: 10_000,
  });
  // All of that without a navigation or reload.
  expect(a.url()).toBe(url);
  console.log(`messages live: B's message reached A's open conversation in ${arrivedMs} ms`);

  // Every sidebar count comes from one endpoint (Messages on → a number, not null).
  const counts = (await (await b.request.get("/api/nav-counts")).json()) as Record<string, number | null>;
  expect(Object.keys(counts).sort()).toEqual(["announcements", "helpDesk", "helpRequests", "inbox", "lowStock", "messages", "signOff", "todoExtra"]);
  expect(typeof counts.messages).toBe("number");
  await a.context().close();
  await b.context().close();
});

test("messages: an administrator who is not a participant gets not-found", async ({ browser }) => {
  const page = await signedIn(browser, ADMIN);
  // Their own list does not include it.
  const list = await page.request.get("/api/messages/conversations");
  expect(list.status()).toBe(200);
  expect(await list.text()).not.toContain(conversationId);
  // The API answers 404 for the conversation and every action on it.
  const api = `/api/messages/conversations/${conversationId}`;
  for (const response of [
    await page.request.get(api),
    await page.request.post(`${api}/messages`, { data: { body: "let me in" } }),
    await page.request.post(`${api}/read`, { data: {} }),
    await page.request.post(`${api}/mute`, { data: { muted: true } }),
    await page.request.post(`${api}/leave`, { data: {} }),
  ]) {
    expect(response.status()).toBe(404);
    const text = await response.text();
    expect(text).not.toContain(RUN);
    expect(text).not.toContain("onboarding");
  }
  // The page is the same not-found screen as for a conversation that does not exist.
  await page.goto(`/messages/${conversationId}`);
  await expect(page.getByText("Page not found", { exact: true }).filter({ visible: true })).toBeVisible({ timeout: SETTLE_MS });
  await expect(page.getByText(RUN)).toHaveCount(0);
  expect(await page.content()).not.toContain(FIRST);
  await shot(page, "messages-admin-not-found-desktop");
  await page.context().close();
});

test("messages: phone — list, then the conversation, then back", async ({ browser }) => {
  const page = await signedIn(browser, A, PHONE);
  await page.goto("/messages");
  const row = page.locator(`a[data-conversation-id="${conversationId}"]`).filter({ visible: true });
  await expect(row).toBeVisible({ timeout: SETTLE_MS });
  await expect(pane(page)).toHaveCount(0);
  await shot(page, "messages-list-phone");
  await row.click();
  await page.waitForURL(new RegExp(`/messages/${conversationId}$`));
  await expect(bodies(page).filter({ hasText: REPLY_1 })).toBeVisible({ timeout: SETTLE_MS });
  await expect(page.getByTestId("messages-list").filter({ visible: true })).toHaveCount(0);
  await expect(pane(page).getByTestId("message-composer")).toBeVisible();
  await shot(page, "messages-conversation-phone");
  await pane(page).getByRole("link", { name: "Back to messages" }).click();
  await page.waitForURL(/\/messages$/);
  await expect(row).toBeVisible({ timeout: SETTLE_MS });
  await page.context().close();
});
