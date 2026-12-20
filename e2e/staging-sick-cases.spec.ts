import { expect, test, type Page } from "playwright/test";

/**
 * Extended sick leave on STAGING (step 3): with a sick leave policy in force,
 * a sick request past the ordinary balance is accepted; only the ordinary
 * days come off the balance, the rest are extended days with proposed
 * stages and pay held, and a case opens. Without a policy the same request
 * is refused as before. The request is withdrawn and the policy archived.
 *
 * The staging employee has 14 sick days in the contract year from
 * 2027-01-12. Sick Leave charges the weekends inside an absence, so 1–26
 * March 2027 is 26 days: 1–14 March ordinary, 12 extended from 15 March.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const FROM = "2027-03-01";
const TO = "2027-03-26";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(420_000);
test.describe.configure({ mode: "serial" });

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

/** Fills the request form as far as sending it; returns the message shown when it is refused. */
async function sendSickRequest(page: Page): Promise<"sent" | string> {
  await page.goto("/me/leave/new");
  const form = page.locator("form").first();
  await form.getByRole("button", { name: /Sick Leave/ }).click();
  await form.getByRole("button", { name: "Continue" }).click();
  await form.getByLabel("Start date").fill(FROM);
  await form.getByLabel("End date").fill(TO);
  await form.getByRole("button", { name: "Continue" }).click();
  await expect(form.getByText("Chargeable days").first()).toBeVisible({ timeout: SETTLE });
  await form.getByRole("button", { name: "Continue" }).click();
  // Supporting info: the medical certificate for an absence longer than 2 days.
  const attachment = form.locator('input[type="file"][name="attachment"]');
  if (await attachment.isVisible().catch(() => false)) {
    await attachment.setInputFiles({ name: "certificate.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% e2e certificate\n%%EOF\n") });
  }
  for (let i = 0; i < 4 && !(await form.getByRole("heading", { name: /review & submit/i }).isVisible()); i += 1) {
    await form.getByRole("button", { name: "Continue" }).click();
    await page.waitForTimeout(500);
  }
  await expect(form.getByRole("heading", { name: /review & submit/i })).toBeVisible({ timeout: SETTLE });
  await page.getByRole("button", { name: "Submit request" }).click();
  const sent = page.waitForURL((url) => !url.pathname.endsWith("/leave/new"), { timeout: SETTLE }).then(() => "sent" as const);
  const message = page.getByText(/exceeds the available balance/).first();
  const refused = message.waitFor({ timeout: SETTLE }).then(() => message.innerText());
  return Promise.race([sent, refused]);
}

test("extended sick leave: refused without a policy, accepted under one", async ({ page }) => {
  // No policy covers anyone on a fresh copy of production: refused as before.
  await signIn(page, EMPLOYEE);
  const before = await sendSickRequest(page);
  expect(before).not.toBe("sent");
  expect(before).toMatch(/exceeds the available balance of 14/);
  expect(before).toMatch(/no sick leave policy covers/);

  // HR sets one up for everyone, with two stages, in force today.
  await signIn(page, ADMIN);
  const name = `E2E extended sick ${Date.now()}`;
  await page.goto("/people/leave/sick-policies");
  await page.getByTestId("sick-policy-create").locator('input[name="name"]').fill(name);
  await page.getByTestId("sick-policy-create").getByRole("button", { name: "Add policy" }).click();
  await page.waitForURL(/\/people\/leave\/sick-policies\/[^/]+$/, { timeout: SETTLE });
  const policyUrl = page.url();
  const editor = page.getByTestId("sick-policy-editor");
  await editor.locator('input[name="rank"]').fill(String(950 + (Date.now() % 40)));
  await editor.getByRole("button", { name: "Add stage" }).click();
  await editor.getByRole("button", { name: "Add stage" }).click();
  await editor.getByLabel("Stage 1 length").fill("3");
  await editor.getByLabel("Stage 1 pay").selectOption({ label: "Full pay" });
  await editor.getByLabel("Stage 2 length").fill("30");
  await editor.getByLabel("Stage 2 pay").selectOption({ label: "Half pay" });
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible({ timeout: SETTLE });
  const activate = page.getByTestId("sick-policy-activate");
  await activate.getByLabel(/I have checked/).check();
  await activate.getByRole("button", { name: "Activate version 1" }).click();
  await expect(page.getByText("Version 1 is in force from today.")).toBeVisible({ timeout: SETTLE });

  // The same request now goes through: 12 days past the balance, a case opens.
  await signIn(page, EMPLOYEE);
  expect(await sendSickRequest(page)).toBe("sent");
  const card = page.getByTestId("sick-extended-card");
  await expect(card).toBeVisible({ timeout: SETTLE });
  await expect(card).toContainText("12 days from 15 Mar 2027");
  await expect(card).toContainText(name);
  await expect(card).toContainText("They take nothing from the balance.");
  await expect(card).toContainText("Pay for these days is held until their pay is decided.");
  await expect(page.getByTestId("sick-extended-stages")).toContainText("Stage 1: 3 days");
  await expect(page.getByTestId("sick-extended-stages")).toContainText("Full pay");
  await expect(page.getByTestId("sick-extended-stages")).toContainText("Stage 2: 9 days");
  await expect(page.getByTestId("sick-extended-stages")).toContainText("Half pay");
  await expect(card).toContainText(/Case SLC-2027-\d{4} · open/);

  // Put things back: withdraw the request, archive the policy.
  const withdraw = page.getByRole("button", { name: "Withdraw", exact: true });
  if (!(await withdraw.isVisible())) await page.getByText("Withdraw request").first().click();
  await withdraw.click();
  await expect(page.getByText(/withdrawn/i).first()).toBeVisible({ timeout: SETTLE });
  await signIn(page, ADMIN);
  await page.goto(policyUrl);
  await page.getByLabel("Archived (covers nobody)").check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Archived: it covers nobody now.")).toBeVisible({ timeout: SETTLE });
});
