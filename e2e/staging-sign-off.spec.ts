import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Contract and policy sign-off on STAGING: HR publishes a policy; an
 * employee reads and signs it (a wrong name is refused); HR sees the
 * signature, publishes a version that asks again, and archives the policy
 * at the end. Writes staging data only (in-app notifications, no email).
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.describe.configure({ mode: "serial" });

function pdf(text: string): Buffer {
  const body = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const TITLE = `E2E Code of conduct ${Date.now().toString().slice(-6)}`;
let policyUrl = "";

async function expectNotFound(page: Page, url: string) {
  await page.goto(url);
  await expect(page.getByText("Page not found").first()).toBeVisible({ timeout: SETTLE });
}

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

test("HR publishes a policy for all staff", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto("/announcements?view=policies");
  await expect(page.getByTestId("policies-tab").filter({ visible: true }).first()).toBeVisible();
  await page.getByTestId("new-policy").filter({ visible: true }).first().click();
  await page.getByLabel("Title").fill(TITLE);
  await page.getByTestId("policy-file").setInputFiles({ name: "code-of-conduct.pdf", mimeType: "application/pdf", buffer: pdf("Version 1") });
  await page.getByTestId("save-policy").click();
  await page.waitForURL(/\/announcements\/policies\/[^/]+$/, { timeout: SETTLE });
  policyUrl = new URL(page.url()).pathname;
  await expect(page.getByTestId("policy-roster")).toBeVisible({ timeout: SETTLE });
  const file = await page.request.get(`${policyUrl}/file`);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toContain("application/pdf");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/sign-off-policy-admin.png`, fullPage: true });
});

test("the employee is asked, a wrong name is refused, and the right name signs", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await page.goto("/announcements?view=policies");
  const waiting = page.getByTestId("sign-off-waiting");
  await expect(waiting).toContainText(TITLE, { timeout: SETTLE });
  await expect(page.getByTestId("announcements-badge").first()).toBeVisible({ timeout: SETTLE });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/sign-off-employee.png`, fullPage: true });
  await page.goto(policyUrl);
  await expect(page.getByTestId("policy-viewer")).toBeVisible();
  await page.getByTestId("open-sign-dialog").click();
  const dialog = page.getByTestId("sign-dialog");
  const hint = (await dialog.getByText(/As on your record:/).textContent()) ?? "";
  const name = hint.match(/As on your record: (.+?)\. /)?.[1] ?? "";
  expect(name.length).toBeGreaterThan(2);
  await expect(page.getByTestId("confirm-sign")).toBeDisabled();
  await page.getByTestId("sign-agree").check();
  await page.getByTestId("sign-name").fill("Somebody Else");
  await page.getByTestId("confirm-sign").click();
  await expect(page.getByText(/Type your name as it is on your record/)).toBeVisible({ timeout: SETTLE });
  await page.getByTestId("sign-name").fill(name.toUpperCase());
  await page.getByTestId("confirm-sign").click();
  await expect(page.getByTestId("policy-signed-note")).toContainText("version 1", { timeout: SETTLE });
  await page.goto("/announcements?view=policies");
  await expect(page.getByTestId("sign-off-signed")).toContainText(TITLE);
});

test("HR sees the signature, publishes a version that asks again, then archives", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto(policyUrl);
  await expect(page.getByTestId("policy-roster")).toContainText("Version 1", { timeout: SETTLE });
  await page.getByTestId("new-policy-version").filter({ visible: true }).first().click();
  await page.locator('input[name="file"]').setInputFiles({ name: "code-of-conduct-v2.pdf", mimeType: "application/pdf", buffer: pdf("Version 2") });
  await page.getByLabel("What changed").fill("New section on gifts.");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText(/Version 2 published/)).toBeVisible({ timeout: SETTLE });
  await expect(page.getByRole("heading", { name: /Version 2/ }).first()).toBeVisible({ timeout: SETTLE });

  const employee = await signIn(browser, EMPLOYEE);
  await employee.goto("/announcements?view=policies");
  await expect(employee.getByTestId("sign-off-waiting")).toContainText(TITLE, { timeout: SETTLE });

  await page.reload();
  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText(/Policy archived/)).toBeVisible({ timeout: SETTLE });
  await employee.goto("/announcements?view=policies");
  // Archived: nobody is asked any more.
  await expect(employee.getByText(TITLE)).toHaveCount(0);
});

test("HR deletes the policy; it disappears from Policies", async ({ browser }) => {
  const page = await signIn(browser, ADMIN);
  await page.goto(policyUrl);
  await page.getByTestId("delete-policy").click();
  await page.getByTestId("delete-policy-form").getByLabel(/Why delete/).fill("Test policy made in error");
  await page.getByTestId("delete-policy-form").getByRole("button", { name: "Delete policy" }).click();
  await page.waitForURL(/\/announcements\?view=policies$/, { timeout: SETTLE });
  await expect(page.getByRole("main").getByText(TITLE)).toHaveCount(0);
  await expectNotFound(page, policyUrl);
  expect((await page.request.get(`${policyUrl}/file`)).status()).toBe(404);
});

test("a question holds a policy open until HR answers, then it can be acknowledged", async ({ browser }) => {
  const title = `${TITLE} question`;
  const hr = await signIn(browser, ADMIN);
  await hr.goto("/announcements?view=policies");
  await hr.getByTestId("new-policy").filter({ visible: true }).first().click();
  await hr.getByLabel("Title").fill(title);
  await hr.getByRole("radio", { name: /Read, understand and acknowledge/ }).check();
  await hr.getByTestId("policy-file").setInputFiles({ name: "gifts.pdf", mimeType: "application/pdf", buffer: pdf("Gifts") });
  await hr.getByTestId("save-policy").click();
  await hr.waitForURL(/\/announcements\/policies\/[^/]+$/, { timeout: SETTLE });
  const url = new URL(hr.url()).pathname;

  const employee = await signIn(browser, EMPLOYEE);
  await employee.goto(url);
  await expect(employee.getByTestId("acknowledge-submit")).toBeDisabled({ timeout: SETTLE });
  await employee.getByTestId("ask-question").click();
  await employee.getByLabel("What would you like explained?").fill("What counts as a gift?");
  await employee.getByRole("button", { name: "Send question" }).click();
  await expect(employee.getByText("Waiting for an answer")).toBeVisible({ timeout: SETTLE });
  await expect(employee.getByTestId("acknowledge-form")).toHaveCount(0);

  await hr.reload();
  await hr.getByLabel(/^Answer /).first().fill("Anything worth more than a coffee.");
  await hr.getByRole("button", { name: "Send answer" }).click();
  await expect(hr.getByRole("button", { name: "Send answer" })).toHaveCount(0, { timeout: SETTLE });

  await employee.reload();
  await employee.getByTestId("acknowledge-agree").check();
  await employee.getByTestId("acknowledge-submit").click();
  await expect(employee.getByTestId("policy-signed-note")).toContainText("version 1", { timeout: SETTLE });
  await hr.reload();
  await hr.getByRole("button", { name: "Archive" }).click();
  await expect(hr.getByText(/Policy archived/)).toBeVisible({ timeout: SETTLE });
});

test("the old Sign-off address opens Announcements → Policies, and the sidebar has no Sign-off", async ({ browser }) => {
  const page = await signIn(browser, EMPLOYEE);
  await page.goto("/sign-off");
  await page.waitForURL(/\/announcements\?view=policies$/, { timeout: SETTLE });
  await expect(page.getByTestId("policies-tab").filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign-off", exact: true })).toHaveCount(0);
});
