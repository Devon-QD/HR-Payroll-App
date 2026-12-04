import { expect, test, type Page } from "playwright/test";

/**
 * Notes on an employee record, on STAGING: HR writes an internal note (the
 * employee never sees it) and a shared one; the employee reads the shared
 * note under My Profile → Notes with HR and replies; HR sees the reply.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_ID = process.env.E2E_EMPLOYEE_ID ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !EMPLOYEE_ID || !PASSWORD,
  "staging only",
);
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const TAG = Date.now().toString(36);
const INTERNAL = `E2E internal ${TAG}`;
const SHARED = `E2E shared ${TAG}`;
const REPLY = `E2E reply ${TAG}`;

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function addNote(page: Page, text: string, visibility?: "INTERNAL" | "EMPLOYEE") {
  const form = page.getByTestId("record-comment-form").filter({ visible: true }).first();
  await form.getByLabel("New note").fill(text);
  if (visibility) await form.getByLabel("Who can see it").selectOption(visibility);
  await form.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByTestId("record-comment").filter({ hasText: text, visible: true }).first()).toBeVisible();
}

test("HR adds an internal and a shared note, with an attachment", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/people/employees/${EMPLOYEE_ID}`);
  // Who to notify is chosen in a dialog (not a Ctrl-click list).
  const notify = page.getByTestId("record-comment-notify").filter({ visible: true }).first();
  if (await notify.count()) {
    await notify.click();
    const picker = page.getByTestId("record-comment-notify-dialog");
    await picker.getByRole("checkbox").first().check();
    await picker.getByTestId("record-comment-notify-done").click();
    await expect(notify).toContainText(/^Notify (?!…)/);
  }
  await addNote(page, INTERNAL, "INTERNAL");
  if (await notify.count()) await expect(notify).toHaveText("Notify…");
  const form = page.getByTestId("record-comment-form").filter({ visible: true }).first();
  await form.getByLabel("Attach a file").setInputFiles({
    name: "e2e-note.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%E2E attachment\n"),
  });
  await addNote(page, SHARED, "EMPLOYEE");
});

test("the employee sees only the shared note and replies", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  await page.goto("/me");
  const notes = page.getByTestId("record-comments").filter({ visible: true }).first();
  await expect(notes).toContainText(SHARED);
  await expect(notes).not.toContainText(INTERNAL);
  // The shared note's attachment opens for the employee.
  const link = notes.getByTestId("record-comment-attachment").first();
  await expect(link).toContainText("e2e-note.pdf");
  const href = await link.getAttribute("href");
  expect((await page.request.get(href!)).status()).toBe(200);
  await addNote(page, REPLY);
});

test("HR sees the reply", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/people/employees/${EMPLOYEE_ID}`);
  await expect(page.getByTestId("record-comment").filter({ hasText: REPLY, visible: true }).first()).toBeVisible();
});
