import { expect, test, type Browser, type Page } from "playwright/test";
import { LEAVE_GOVERNED } from "./leave-mode";

/**
 * Communication write paths against STAGING ONLY (anonymised, disposable
 * data; the next refresh-staging.sh wipes it). Staging has no SMTP, so no
 * email leaves it. run-e2e.sh passes the admin, an employee, the employee's
 * reporting-line approver and an HR user.
 *
 *   1. Notifications → To do (the old Inbox): employee submits leave →
 *      approver approves it from the detail pane (reached through an old
 *      /inbox link, which lands on To do) → it leaves "To do" → HR confirms.
 *   2. Announcements: admin publishes (acknowledgement required) → employee
 *      sees the banner and dashboard panel and acknowledges → progress
 *      updates → material change (version 2) asks again → reminder → CSV.
 *
 * Saves desktop and phone screenshots of the inbox and announcements.
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const APPROVER = process.env.E2E_APPROVER_EMAIL ?? "";
const HR = process.env.E2E_HR_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const ALLOW_LOCAL = process.env.E2E_ALLOW_LOCAL === "1";
/** Pages can take ~20 s to re-render after an action (pre-existing lag). */
const SETTLE_MS = 45_000;
const PHONE = { width: 390, height: 844 };

test.skip(
  (!/:3443\b/.test(BASE) && !ALLOW_LOCAL) || !ADMIN || !EMPLOYEE || !APPROVER || !PASSWORD,
  "communication write tests run against staging (:3443) with admin, employee and approver logins",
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

/**
 * A weekday from 355 days ahead that changes every 10 s (never clashes with
 * the other write specs). Relative to today so it stays inside the employee's
 * contract; a later leave/contract year is opened when leave is booked in it.
 */
function uniqueWeekday(): string {
  let n = Math.floor(Date.now() / 10_000) % 100;
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 355));
  while (true) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && n-- === 0) break;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return d.toISOString().slice(0, 10);
}

async function submitLeave(page: Page, day: string): Promise<string> {
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  await form.getByRole("button", { name: /Personal Leave/ }).click();
  await form.getByRole("button", { name: "Continue" }).click();
  await form.getByLabel("Start date").fill(day);
  await form.getByLabel("End date").fill(day);
  for (let i = 0; i < 6; i += 1) {
    if (await form.getByRole("heading", { name: /review & submit/i }).isVisible().catch(() => false)) break;
    await form.getByRole("button", { name: "Continue" }).click();
  }
  await page.getByRole("button", { name: "Submit request" }).click();
  await page.waitForURL(/\/people\/leave\/[^/]+$/, { timeout: 30_000 });
  return new URL(page.url()).pathname.split("/").pop()!;
}

// ── 1. Unified inbox ────────────────────────────────────────────────────

let leaveId = "";
let leaveDay = "";

/** "21 Oct 2027", as the To do list shows a one-day request. */
function shownDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d} ${months[m! - 1]} ${y}`;
}

/**
 * The request's row in someone's To do. A Workflow Studio stage is keyed by
 * its task, so it is found by the request's date instead of its id.
 */
function todoRow(page: Page) {
  return LEAVE_GOVERNED
    ? page.locator('[data-item-key^="leave-task:"]').filter({ visible: true }).filter({ hasText: shownDate(leaveDay) })
    : page.locator(`[data-item-key^="leave:${leaveId}:"]`).filter({ visible: true });
}

/** Sign the Workflow Studio stage waiting on this person, on the request itself. */
async function signGoverned(page: Page, name: RegExp) {
  await page.goto(`/people/leave/${leaveId}`);
  const decision = page.getByTestId("governed-decision");
  await decision.getByRole("button", { name }).click();
  await expect(decision).toHaveCount(0, { timeout: SETTLE_MS });
}

test("to do: employee submits leave; it appears in the approver's To do, counted on the bell (no Inbox in the sidebar)", async ({ browser }) => {
  const employee = await signedIn(browser, EMPLOYEE);
  leaveDay = uniqueWeekday();
  leaveId = await submitLeave(employee, leaveDay);
  // The employee sees it under "Waiting on others".
  await employee.goto("/notifications?tab=waiting");
  await expect(employee.locator(`[data-item-key="leave-own:${leaveId}"]`).filter({ visible: true })).toBeVisible();
  await employee.context().close();

  const approver = await signedIn(browser, APPROVER);
  await approver.goto("/notifications");
  await expect(approver.getByRole("heading", { name: "Notifications", exact: true })).toBeVisible();
  await expect(approver.getByTestId("notifications-tab-todo").filter({ visible: true })).toHaveAttribute("aria-current", "page");
  const row = todoRow(approver);
  await expect(row).toBeVisible();
  // The Inbox item is gone from the sidebar; its count is on the bell and the To do tab.
  await expect(approver.getByRole("link", { name: /^Inbox/ })).toHaveCount(0);
  await expect(approver.getByTestId("notifications-tab-count-todo").filter({ visible: true })).toBeVisible();
  await expect(approver.getByTestId("notification-bell-count").filter({ visible: true })).toBeVisible({ timeout: 35_000 });
  await approver.getByTestId("notification-bell").filter({ visible: true }).click();
  await expect(approver.getByTestId("bell-todo-count")).toBeVisible();
  await shot(approver, "notifications-bell-todo-desktop");
  await approver.keyboard.press("Escape");
  await approver.context().close();
});

test("to do: an old /inbox link lands on To do; the approver approves from the detail pane; it leaves To do", async ({ browser }) => {
  const page = await signedIn(browser, APPROVER);
  // Old links (bookmarks, emails) keep working: same view, same item.
  const itemKey = await (async () => {
    await page.goto("/notifications");
    return (await todoRow(page).getAttribute("data-item-key"))!;
  })();
  await page.goto(`/inbox?item=${encodeURIComponent(itemKey)}`);
  await page.waitForURL((url) => url.pathname === "/notifications" && url.searchParams.get("item") === itemKey);
  const detail = page.getByTestId("inbox-detail").filter({ visible: true });
  await expect(detail).toBeVisible({ timeout: 20_000 });
  if (LEAVE_GOVERNED) {
    // A Workflow Studio stage is signed here too, with the balance and who else is away beside it.
    const decision = detail.getByTestId("governed-decision");
    await expect(decision).toBeVisible();
    await expect(detail).toContainText("Also away");
    await shot(page, "todo-leave-detail-desktop");
    await decision.getByRole("button", { name: /^(approve|recommend)/i }).click();
    // The next one opens and says what was saved, or the list is finished.
    await expect(page.getByTestId("todo-saved").or(page.getByTestId("todo-finished")).filter({ visible: true }).first()).toBeVisible({ timeout: SETTLE_MS });
    await shot(page, "todo-next-desktop");
    await page.goto("/notifications");
    await expect(page.getByRole("heading", { name: "Notifications", exact: true })).toBeVisible();
    await expect(todoRow(page)).toHaveCount(0);
    await page.context().close();
    return;
  }
  await expect(detail.getByTestId("inbox-leave-actions")).toBeVisible();
  await expect(detail.getByRole("button", { name: "Return for correction" })).toBeVisible();
  await shot(page, "todo-leave-detail-desktop");

  await detail.getByLabel("Decision comment").fill("E2E: approved from To do.");
  await detail.getByRole("button", { name: "Approve", exact: true }).click();
  // Decided once, on the leave request: the inbox no longer offers it.
  await expect(detail.getByTestId("inbox-leave-actions")).toHaveCount(0, { timeout: SETTLE_MS });
  await page.goto("/notifications");
  await expect(page.locator(`[data-item-key^="leave:${leaveId}:"]`).filter({ visible: true })).toHaveCount(0);
  // It moves to "Waiting on others" (HR step) or "Done".
  await page.goto("/notifications?tab=waiting");
  await expect(page.getByTestId("inbox-split").filter({ visible: true })).toBeVisible();
  await expect(page.getByTestId("inbox-count-waiting").filter({ visible: true })).toBeVisible();
  await page.waitForTimeout(500);
  const waiting = await page.locator(`[data-item-key="leave-decided:${leaveId}"]`).filter({ visible: true }).count();
  if (waiting === 0) {
    await page.goto("/notifications?tab=done");
    await expect(page.locator(`[data-item-key="leave-decided:${leaveId}"]`).filter({ visible: true })).toBeVisible();
  }
  await page.context().close();
});

test("to do: HR confirms from To do; the request is approved", async ({ browser }) => {
  test.skip(!HR, "Set E2E_HR_EMAIL (a user holding leave.manage)");
  const page = await signedIn(browser, HR);
  await page.goto("/notifications");
  if (LEAVE_GOVERNED) {
    await expect(todoRow(page)).toBeVisible({ timeout: SETTLE_MS });
    await shot(page, "todo-hr-desktop");
    await signGoverned(page, /^(approve|confirm|verify|acknowledge|process|complete)/i);
    await expect(page.locator("main")).toContainText(/Approved/, { timeout: SETTLE_MS });
    await page.context().close();
    return;
  }
  const row = page.locator(`[data-item-key^="leave:${leaveId}:"]`).filter({ visible: true });
  if ((await row.count()) === 0) {
    // HR rights shortcut: the approver's decision already finalised it.
    await page.goto(`/people/leave/${leaveId}`);
    await expect(page.locator("main")).toContainText(/Approved/);
    await page.context().close();
    return;
  }
  await shot(page, "todo-hr-desktop");
  await row.click();
  const detail = page.getByTestId("inbox-detail").filter({ visible: true });
  await detail.getByRole("button", { name: /^(Approve|Confirm \(HR\))$/ }).click();
  await expect(detail.getByTestId("inbox-leave-actions")).toHaveCount(0, { timeout: SETTLE_MS });
  await page.goto(`/people/leave/${leaveId}`);
  await expect(page.locator("main")).toContainText(/Approved/, { timeout: SETTLE_MS });
  await page.context().close();
});

test("to do: phone layout is list, then detail with a way back", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE, PHONE);
  await page.goto("/notifications?tab=waiting");
  await expect(page.getByTestId("inbox-split").filter({ visible: true })).toBeVisible();
  await shot(page, "todo-list-phone");
  const first = page.getByTestId("inbox-list").filter({ visible: true }).locator("a").first();
  if ((await first.count()) > 0) {
    await first.click();
    await expect(page.getByTestId("inbox-detail").filter({ visible: true })).toBeVisible();
    await expect(page.getByTestId("inbox-list").filter({ visible: true })).toBeHidden();
    await expect(page.getByRole("link", { name: "Back to To do" })).toBeVisible();
    await shot(page, "todo-detail-phone");
  }
  await page.context().close();
});

// ── 2. Announcements ────────────────────────────────────────────────────

const TITLE = `E2E policy update ${Date.now().toString(36)}`;
let announcementPath = "";
let audience = 0;

function inDays(days: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function progress(page: Page): Promise<[number, number]> {
  const text = (await page.getByTestId("ack-progress").filter({ visible: true }).innerText()).replace(/\s+/g, " ");
  const m = /(\d+)\s*\/\s*(\d+)/.exec(text);
  if (!m) throw new Error(`unexpected progress text: ${text}`);
  return [Number(m[1]), Number(m[2])];
}

test("announcements: admin publishes to all staff with acknowledgement required", async ({ browser }) => {
  const page = await signedIn(browser, ADMIN);
  await page.goto("/announcements/new");
  const editor = page.getByTestId("announcement-editor").filter({ visible: true });
  await editor.getByLabel("Title").fill(TITLE);
  await editor
    .locator("#announcement-body")
    .fill("## What’s changing\nFrom **1 February**, carry-over is capped at 10 days.\n\n- Read the policy\n- Acknowledge below\n\n<script>alert(1)</script>");
  await editor.getByLabel(/Ask people to confirm/).check();
  await editor.getByLabel(/Acknowledge by/).fill(inDays(10));
  await expect(editor.getByTestId("audience-count")).toContainText(/\d+ (people|person)\. Board members are\s+excluded/);
  await shot(page, "announcement-editor-desktop");

  await editor.getByTestId("publish-announcement").click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog).toContainText(/Board members are always excluded/);
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await page.waitForURL((url) => /^\/announcements\/[^/]+$/.test(url.pathname) && !url.pathname.endsWith("/new"), {
    timeout: SETTLE_MS,
  });
  announcementPath = new URL(page.url()).pathname;
  await expect(page.getByTestId("ack-tracking").filter({ visible: true })).toBeVisible({ timeout: SETTLE_MS });
  [, audience] = await progress(page);
  expect(audience).toBeGreaterThan(0);
  expect((await progress(page))[0]).toBe(0);
  await shot(page, "announcement-tracking-desktop");
  await page.context().close();
});

test("announcements: employee sees banner and dashboard panel, reads (escaped) and acknowledges", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  // Employee-only accounts land on /me (their home); others on the dashboard.
  await page.goto("/");
  await page.waitForURL(/\/(me)?$/);
  await expect(page.getByTestId("announcement-banner").filter({ visible: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("dashboard-announcements").filter({ visible: true })).toContainText(TITLE);
  await shot(page, "announcement-dashboard-employee-desktop");

  await page.goto(announcementPath);
  const reader = page.getByTestId("announcement-reader").filter({ visible: true });
  await expect(reader).toContainText(TITLE);
  // Rich text renders; the script tag is shown as text, never run.
  await expect(reader.getByTestId("announcement-body").locator("h2")).toContainText("What’s changing");
  await expect(reader.getByTestId("announcement-body").locator("script")).toHaveCount(0);
  await expect(reader.getByTestId("announcement-body")).toContainText("<script>alert(1)</script>");
  await reader.getByRole("button", { name: "I have read and understood" }).click();
  await expect(reader.getByTestId("announcement-acknowledged")).toBeVisible({ timeout: SETTLE_MS });
  await page.context().close();

  const phone = await signedIn(browser, EMPLOYEE, PHONE);
  await phone.goto(announcementPath);
  await expect(phone.getByTestId("announcement-reader").filter({ visible: true })).toBeVisible();
  await shot(phone, "announcement-employee-phone");
  await phone.context().close();
});

test("announcements: progress updates; material change asks again; reminder; CSV", async ({ browser }) => {
  const page = await signedIn(browser, ADMIN);
  await page.goto(announcementPath);
  await expect.poll(async () => (await progress(page))[0], { timeout: SETTLE_MS }).toBe(1);

  // CSV export (same session cookies).
  const csv = await page.request.get(`${announcementPath}/export`);
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toContain("text/csv");
  const body = await csv.text();
  expect(body).toContain("Name,Department,Opened,Acknowledged");
  expect(body.trim().split(/\r?\n/)).toHaveLength(audience + 1);

  // Edit after publishing → version 2 draft; publish as a material change.
  const editor = page.getByTestId("announcement-editor").filter({ visible: true });
  await editor.locator("#announcement-body").fill("## What’s changing\nCarry-over is now capped at **8** days.");
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(page.locator("main")).toContainText(/draft version 2/, { timeout: SETTLE_MS });
  await page.getByTestId("material-change").filter({ visible: true }).check();
  await editor.getByTestId("publish-announcement").click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog).toContainText(/acknowledge again/);
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByTestId("announcement-versions").filter({ visible: true })).toContainText(/Material change/, { timeout: SETTLE_MS });
  await expect.poll(async () => (await progress(page))[0], { timeout: SETTLE_MS }).toBe(0);
  await expect(page.getByTestId("ack-pending-list").filter({ visible: true })).toContainText(/acknowledged version 1/);

  // Reminder to everyone still pending.
  await page.getByTestId("send-reminder").filter({ visible: true }).click();
  const confirm = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await confirm.getByRole("button", { name: "Send reminder", exact: true }).click();
  await expect(page.getByText(/Reminder sent to \d+/)).toBeVisible({ timeout: SETTLE_MS });
  await shot(page, "announcement-tracking-v2-desktop");
  await page.context().close();

  const phone = await signedIn(browser, ADMIN, PHONE);
  await phone.goto(announcementPath);
  await expect(phone.getByTestId("ack-tracking").filter({ visible: true })).toBeVisible();
  await shot(phone, "announcement-editor-phone");
  await phone.goto("/announcements");
  await shot(phone, "announcements-list-phone");
  await phone.context().close();
});

test("announcements: employee is asked again after the material change, and To do lists it", async ({ browser }) => {
  const page = await signedIn(browser, EMPLOYEE);
  await page.goto("/notifications");
  const row = page.locator(`[data-item-key="announcement:${announcementPath.split("/").pop()}"]`).filter({ visible: true });
  await expect(row).toBeVisible();
  await expect(row).toContainText(/acknowledge again/i);
  await row.click();
  await expect(page.getByTestId("inbox-detail").filter({ visible: true })).toContainText("Carry-over is now capped at 8 days.");
  await shot(page, "todo-announcement-desktop");
  await page.getByTestId("inbox-detail").filter({ visible: true }).getByRole("button", { name: "I have read and understood" }).click();
  await expect(page.getByTestId("inbox-detail").filter({ visible: true }).getByTestId("announcement-acknowledged")).toBeVisible({ timeout: SETTLE_MS });

  await page.goto("/announcements?view=feed");
  await shot(page, "announcements-feed-employee-desktop");
  await page.context().close();

  const admin = await signedIn(browser, ADMIN);
  await admin.goto("/announcements");
  await expect(admin.getByRole("heading", { name: "Announcements" })).toBeVisible();
  await shot(admin, "announcements-list-desktop");
  await admin.goto(announcementPath);
  await expect.poll(async () => (await progress(admin))[0], { timeout: SETTLE_MS }).toBe(1);
  await admin.context().close();
});

test("announcements: a never-published draft can be deleted", async ({ browser }) => {
  const page = await signedIn(browser, ADMIN);
  await page.goto("/announcements/new");
  const editor = page.getByTestId("announcement-editor").filter({ visible: true });
  const draftTitle = `E2E draft to delete ${Date.now().toString(36)}`;
  await editor.getByLabel("Title").fill(draftTitle);
  await editor.locator("#announcement-body").fill("Created by mistake.");
  await editor.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL((url) => /^\/announcements\/[^/]+$/.test(url.pathname) && !url.pathname.endsWith("/new"), {
    timeout: SETTLE_MS,
  });
  const draftPath = new URL(page.url()).pathname;
  await page.getByTestId("announcement-delete").filter({ visible: true }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Delete draft" }).click();
  await page.waitForURL((url) => url.pathname === "/announcements", { timeout: SETTLE_MS });
  await page.goto(draftPath);
  await expect(page.getByText("Page not found", { exact: true }).filter({ visible: true })).toBeVisible({ timeout: SETTLE_MS });
  await page.context().close();
});

test("announcements: a published announcement is deleted only after typing its title; employees stop seeing it", async ({ browser }) => {
  const admin = await signedIn(browser, ADMIN);
  await admin.goto(announcementPath);
  await admin.getByTestId("announcement-delete").filter({ visible: true }).click();
  const dialog = admin.getByRole("dialog");
  const submit = dialog.getByTestId("announcement-delete-submit");
  await expect(submit).toBeDisabled();
  await dialog.getByTestId("announcement-delete-confirm").fill("not the title");
  await expect(submit).toBeDisabled();
  const title = (await dialog.locator("label span.font-semibold").innerText()).trim();
  await dialog.getByTestId("announcement-delete-confirm").fill(title);
  await shot(admin, "announcement-delete-confirm-desktop");
  await submit.click();
  await admin.waitForURL((url) => url.pathname === "/announcements", { timeout: SETTLE_MS });
  await admin.goto(announcementPath);
  await expect(admin.getByText("Page not found", { exact: true }).filter({ visible: true })).toBeVisible({ timeout: SETTLE_MS });
  await admin.context().close();

  const page = await signedIn(browser, EMPLOYEE);
  const id = announcementPath.split("/").pop();
  await page.goto("/notifications");
  await expect(page.locator(`[data-item-key="announcement:${id}"]`)).toHaveCount(0);
  await page.goto("/announcements?view=feed");
  await expect(page.locator(`a[href="${announcementPath}"]`)).toHaveCount(0);
  await page.goto(announcementPath);
  await expect(page.getByText("Page not found", { exact: true }).filter({ visible: true })).toBeVisible({ timeout: SETTLE_MS });
  await page.context().close();
});
