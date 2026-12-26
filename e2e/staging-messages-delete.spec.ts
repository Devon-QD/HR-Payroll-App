import { existsSync, readFileSync } from "node:fs";

import { expect, test, type Browser, type Page, type Locator } from "playwright/test";

/**
 * Direct messages, phase 2: deleting (STAGING ONLY). run-e2e.sh runs this
 * after staging-messages.spec.ts, once it has made that spec's conversation
 * an hour old in the staging database. Afterwards run-e2e.sh checks by id
 * that the conversation's rows are gone.
 *
 *   1. A deletes their hour-old first message → B sees "Message deleted".
 *   2. A deletes the conversation → gone from A's list (and 404 for A);
 *      B still has it, with the replies.
 *   3. B deletes it too → gone for B (the database rows are checked by
 *      run-e2e.sh).
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const A = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const B = process.env.E2E_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const ID_FILE = `${SHOTS}/messages-conversation-id.txt`;
const SETTLE_MS = 45_000;
/** Text of phase 1's first message (A → B). */
const FIRST_TEXT = "is the onboarding pack for Monday's starter ready?";
const REPLY_TEXT = "it's in their record under Documents";

test.skip(!/:3443\b/.test(BASE) || !A || !B || !PASSWORD || !SHOTS || !existsSync(ID_FILE), "runs after staging-messages.spec.ts on staging");
test.use({ ignoreHTTPSErrors: true });
test.describe.configure({ mode: "serial", timeout: 180_000 });

const conversationId = existsSync(ID_FILE) ? readFileSync(ID_FILE, "utf8").trim() : "";

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  return page;
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

// The visible confirm box once its opening animation has finished: a click that
// lands mid-animation can dismiss it instead (seen intermittently on staging).
// A click on a page still starting up can do nothing, so it is tried again.
async function openedDialog(page: Page, open: Locator) {
  const dialog = page.getByRole("dialog").filter({ visible: true });
  await expect(async () => {
    if (!(await dialog.isVisible())) await open.click({ timeout: 2_000 });
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: SETTLE_MS });
  await dialog.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((x) => x.finished)));
  return dialog;
}

const pane = (page: Page) => page.getByTestId("conversation-pane").filter({ visible: true });
const bodies = (page: Page) => pane(page).getByTestId("message-body");
const listRow = (page: Page) => page.locator(`a[data-conversation-id="${conversationId}"]`).filter({ visible: true });

type ApiMessage = { id: string; mine: boolean; body: string | null; deleted: boolean; createdAt: string };

test("delete: A deletes an hour-old message; B sees 'Message deleted'", async ({ browser }) => {
  const a = await signedIn(browser, A);
  const api = await a.request.get(`/api/messages/conversations/${conversationId}`);
  expect(api.status()).toBe(200);
  const first = ((await api.json()).conversation.messages as ApiMessage[]).find((m) => m.mine && m.body?.includes(FIRST_TEXT));
  expect(first, "phase 1's first message").toBeTruthy();
  // Well past the old 15-minute window.
  expect(Date.now() - Date.parse(first!.createdAt)).toBeGreaterThan(45 * 60_000);

  await a.goto(`/messages/${conversationId}`);
  const bubble = pane(a).locator(`[data-message-id="${first!.id}"]`);
  await expect(bubble).toContainText(FIRST_TEXT, { timeout: SETTLE_MS });
  const confirmBox = await openedDialog(a, bubble.getByRole("button", { name: "Delete message" }));
  await confirmBox.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(bubble.getByTestId("message-body")).toHaveText("Message deleted", { timeout: SETTLE_MS });
  await a.context().close();

  const b = await signedIn(browser, B);
  await b.goto(`/messages/${conversationId}`);
  await expect(bodies(b).filter({ hasText: REPLY_TEXT }).first()).toBeVisible({ timeout: SETTLE_MS });
  // That message is a tombstone for B, and its text is not in B's copy.
  await expect(pane(b).locator(`[data-message-id="${first!.id}"]`).getByTestId("message-body")).toHaveText("Message deleted");
  const bView = await b.request.get(`/api/messages/conversations/${conversationId}`);
  const deletedForB = ((await bView.json()).conversation.messages as ApiMessage[]).find((m) => m.id === first!.id);
  expect(deletedForB).toMatchObject({ body: null, deleted: true });
  await shot(b, "messages-delete-old-message-b-desktop");
  await b.context().close();
});

test("delete: A deletes the conversation; it is gone for A and still there for B", async ({ browser }) => {
  const a = await signedIn(browser, A);
  await a.goto(`/messages/${conversationId}`);
  await expect(pane(a)).toBeVisible({ timeout: SETTLE_MS });
  const dialog = await openedDialog(a, pane(a).getByTestId("conversation-delete"));
  await expect(dialog).toContainText("keeps their copy");
  await shot(a, "messages-delete-conversation-confirm-desktop");
  await dialog.getByRole("button", { name: "Delete conversation" }).click();
  await a.waitForURL((url) => url.pathname.startsWith("/messages") && !url.pathname.includes(conversationId), { timeout: SETTLE_MS });
  await expect(listRow(a)).toHaveCount(0, { timeout: SETTLE_MS });
  expect((await a.request.get(`/api/messages/conversations/${conversationId}`)).status()).toBe(404);
  expect(await (await a.request.get("/api/messages/conversations")).text()).not.toContain(conversationId);
  await a.context().close();

  const b = await signedIn(browser, B);
  await b.goto("/messages");
  await expect(listRow(b)).toBeVisible({ timeout: SETTLE_MS });
  await listRow(b).click();
  await expect(bodies(b).filter({ hasText: REPLY_TEXT }).first()).toBeVisible({ timeout: SETTLE_MS });
  await expect(pane(b).getByTestId("conversation-lock")).toHaveText("Only the 2 of you can read this conversation");
  await shot(b, "messages-after-a-deleted-b-desktop");
  await b.context().close();
});

test("delete: B deletes it too; it is gone for B", async ({ browser }) => {
  const b = await signedIn(browser, B);
  await b.goto(`/messages/${conversationId}`);
  await expect(pane(b)).toBeVisible({ timeout: SETTLE_MS });
  await (await openedDialog(b, pane(b).getByTestId("conversation-delete"))).getByRole("button", { name: "Delete conversation" }).click();
  await b.waitForURL((url) => url.pathname.startsWith("/messages") && !url.pathname.includes(conversationId), { timeout: SETTLE_MS });
  await expect(listRow(b)).toHaveCount(0, { timeout: SETTLE_MS });
  expect((await b.request.get(`/api/messages/conversations/${conversationId}`)).status()).toBe(404);
  await b.context().close();
});
