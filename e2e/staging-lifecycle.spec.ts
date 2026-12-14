import { expect, test, type Page } from "playwright/test";

/**
 * People lifecycle on STAGING: the page and its filters, the report, a
 * template tried and published, a document issued and cancelled, a job change
 * looked at, and what an employee must never reach. Opens no case.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_ID = process.env.E2E_EMPLOYEE_ID ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD || !EMPLOYEE_ID, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000, navigationTimeout: 30_000 });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/lifecycle-${name}.png`, fullPage: true }); };

test("the page shows people by stage, narrows, and downloads", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/people/lifecycle");
  await expect(page.getByRole("heading", { level: 1, name: "People lifecycle" })).toBeVisible();
  const people = page.getByTestId("lifecycle-person");
  await expect(people.first()).toBeVisible();
  await shot(page, "page");
  await page.getByRole("navigation", { name: "Stage" }).getByRole("link", { name: /Working/ }).click();
  await page.waitForURL(/stage=WORKING/);
  for (const stage of await people.evaluateAll((all) => all.map((one) => (one as HTMLElement).dataset.stage))) expect(stage).toBe("WORKING");
  const name = (await people.first().getByRole("link").first().innerText()).trim();
  await page.goto(`/people/lifecycle?query=${encodeURIComponent(name)}`);
  await expect(people.first()).toContainText(name);

  await page.goto("/reports/people/lifecycle");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const file = await page.request.get("/reports/people/lifecycle/export?format=xlsx");
  expect(file.status()).toBe(200);
  expect((await file.body()).subarray(0, 2).toString()).toBe("PK");
});

test("a template starts from a ready-made list, is tried, then published", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/people/lifecycle/templates/new?kind=onboarding&from=full-start");
  const tasks = page.getByTestId("template-task");
  await expect(tasks).toHaveCount(11);
  const title = (row: number) => tasks.nth(row).locator(".font-medium").first();
  const second = await title(1).innerText();
  await tasks.nth(1).getByRole("button", { name: /up/i }).click();
  await expect(title(0)).toHaveText(second);
  await page.locator("#trial-person").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Try it" }).click();
  await expect(page.getByText(/Nothing was saved or sent/)).toBeVisible();
  await shot(page, "template");
  // Used only when chosen by hand, so it changes nobody's onboarding.
  await page.getByLabel("Name", { exact: true }).fill(`Staging test ${Date.now()}`);
  await page.getByRole("button", { name: "Publish" }).click();
  await page.waitForURL((url) => /\/templates\/[^/]+$/.test(url.pathname) && !url.pathname.endsWith("/new"));
  await expect(page.getByText(/version 1/i).first()).toBeVisible();
});

test("a document is issued with a number, can be read, and is cancelled, not deleted", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/people/employees/${EMPLOYEE_ID}/lifecycle`);
  await page.locator("#document-kind").selectOption("INFORMATION_FORM");
  await page.getByRole("button", { name: "Issue", exact: true }).click();
  const document = page.getByTestId("lifecycle-document").first();
  await expect(document).toContainText(/LD-\d{4}-\d{4}/);
  await shot(page, "person");
  const href = (await document.getByRole("link").first().getAttribute("href"))!;
  await page.goto(href);
  await expect(page.getByText(/LD-\d{4}-\d{4}/).first()).toBeVisible();
  await shot(page, "document");
  await page.goto(`/people/employees/${EMPLOYEE_ID}/lifecycle`);
  await document.getByRole("button", { name: /^Cancel LD-/ }).click();
  await document.getByLabel("Why is it cancelled?").fill("Staging test");
  await document.getByRole("button", { name: "Cancel the document" }).click();
  await expect(document).toContainText("Cancelled by");

  // Somebody without HR access gets neither the pages nor the document.
  await page.context().clearCookies();
  await signIn(page, EMPLOYEE);
  for (const path of ["/people/lifecycle", "/people/lifecycle/templates", "/reports/people/lifecycle", `/people/employees/${EMPLOYEE_ID}/lifecycle`, href]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("lifecycle-person")).toHaveCount(0);
    await expect(page.getByTestId("lifecycle-document")).toHaveCount(0);
    await expect(page.locator("main, body").first()).not.toContainText(/LD-\d{4}-\d{4}|Outstanding lifecycle requirements|Joining and leaving templates/);
  }
  expect((await page.request.get("/reports/people/lifecycle/export?format=xlsx")).status()).not.toBe(200);
});

test("a job change shows what it affects, is sent for approval, and is cancelled", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/people/employees/${EMPLOYEE_ID}`);
  const position = await page.getByText(/ · /).first().innerText();
  await page.goto(`/people/employees/${EMPLOYEE_ID}/assignments/new`);
  const form = page.locator('form:has([name="departmentId"])');
  const day = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
  // Typed before the page is ready, the date would be lost: choosing a kind
  // changes the form only once it is.
  await expect(async () => {
    await form.locator('[name="kind"]').selectOption("ACTING_APPOINTMENT");
    await expect(form.locator('[name="effectiveTo"]')).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await form.locator('[name="kind"]').selectOption("TRANSFER");
  await form.locator('[name="effectiveFrom"]').fill(day);
  // The first department and position they do not hold already.
  const impact = page.getByTestId("job-change-impact");
  const departments = await form.locator('[name="departmentId"] option:not([value=""])').evaluateAll((all) => all.map((one) => (one as HTMLOptionElement).value));
  for (const department of departments) {
    await form.locator('[name="departmentId"]').selectOption(department);
    const titles = await form.locator('[name="positionId"] option:not([value=""])').allInnerTexts();
    const other = titles.find((title) => !position.includes(title));
    if (!other) continue;
    await form.locator('[name="positionId"]').selectOption({ label: other });
    await expect(page.getByText("Working out the effect")).toHaveCount(0);
    await expect(impact.or(form.getByRole("alert"))).toBeVisible();
    if (await impact.isVisible()) break;
  }
  await expect(impact).toBeVisible();
  await expect(impact).not.toContainText("$");
  await form.locator('[name="reason"]').fill("Staging test");
  await shot(page, "job-change");
  await form.getByRole("button", { name: "Send for approval" }).click();
  await page.waitForURL(/\/job-changes\/[^/]+$/);
  await shot(page, "job-change-sent");
  await page.getByRole("button", { name: "Cancel the change" }).click();
  await page.locator('[name="note"]').fill("Staging test over");
  await page.getByRole("button", { name: "Cancel the change" }).click();
  await expect(page.getByRole("button", { name: "Cancel the change" })).toHaveCount(0);
  // Nothing moved: they still hold the same position.
  await page.goto(`/people/employees/${EMPLOYEE_ID}`);
  await expect(page.getByText(position, { exact: true }).first()).toBeVisible();
});

test("the Overview and the Joining and leaving tab agree on what is left", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/people/employees/${EMPLOYEE_ID}`);
  const tabs = page.locator("nav.nx-record-tabs");
  await expect(tabs.locator('[aria-current="page"]').first()).toHaveText("Overview");
  const line = page.getByTestId("to-do-line");
  const said = (await line.count()) ? Number((await line.innerText()).match(/^\d+/)![0]) : 0;
  await shot(page, "overview");
  await tabs.getByRole("link", { name: "Joining and leaving" }).click();
  await page.waitForURL(/\/lifecycle$/);
  await expect(tabs.locator('[aria-current="page"]').first()).toHaveText("Joining and leaving");
  await expect(page.getByTestId("to-do-count")).toHaveText(said === 0 ? "Nothing" : String(said));
  await expect(page.getByTestId("to-do-list").getByRole("listitem")).toHaveCount(said);
  await shot(page, "joining-leaving");

  // One menu starts things; looking at a dialog starts nothing.
  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Start onboarding" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Only what is missing/).check();
  await expect(dialog.getByTestId("requirement-picker")).toBeVisible();
  await shot(page, "start-onboarding");
  await dialog.getByLabel(/The full checklist/).check();
  await expect(dialog.getByLabel("First day")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Start leaving process" }).click();
  await expect(dialog.getByRole("heading", { name: "Start leaving process" })).toBeVisible();
});
