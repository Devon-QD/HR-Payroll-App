import { expect, test, type Page } from "playwright/test";

import { week } from "./governance-helpers";
import { setSickLeaveEntry } from "./sick-leave-entry";

/**
 * Employment profiles on STAGING (Leave Policy Studio, step 1): a profile is
 * drafted, activated and given to the employee, whose leave form then shows
 * only that leave under its new names. The request keeps the new name.
 * Someone without a profile sees what they always did. The request is
 * withdrawn and the profile ended after.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_NAME = process.env.E2E_EMPLOYEE_NAME ?? "";
const OTHER = process.env.E2E_APPROVER_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;
const WEEKS_AHEAD = 19;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(300_000);

// These days are ahead: sick leave normally waits until the day has passed.
test.beforeAll(({ browser }) => setSickLeaveEntry(browser, "ANY_TIME"));
test.afterAll(({ browser }) => setSickLeaveEntry(browser, "AFTER_DAY"));

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

const picture = (page: Page, name: string) => page.screenshot({ path: `/out/profiles-${name}.png`, fullPage: true });

/** The kinds of leave the form offers. */
async function offered(page: Page): Promise<string> {
  await page.goto("/me/leave/new");
  const group = page.getByRole("group", { name: "What kind of leave?" });
  await expect(group).toBeVisible({ timeout: SETTLE });
  return group.innerText();
}

test("a profile changes the leave one person is offered, and nobody else's", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await signIn(page, OTHER);
  const othersBefore = await offered(page);

  // Draft: vacation and sick leave under new names, personal leave left out.
  await signIn(page, ADMIN);
  await page.goto("/people/leave/profiles");
  const name = `E2E terms ${Date.now()}`;
  const create = page.getByTestId("employment-profile-create");
  await create.locator('input[name="name"]').fill(name);
  await create.getByRole("button", { name: "Add profile" }).click();
  const draft = page.getByTestId("employment-profile-draft");
  await expect(draft).toBeVisible({ timeout: SETTLE });
  await draft.getByLabel(/^Name shown for vacation/i).fill("Annual leave");
  await draft.getByLabel(/^Name shown for sick/i).fill("Illness leave");
  await draft.getByLabel(/^Note for sick/i).fill("Send your certificate to HR.");
  await draft.getByRole("checkbox", { name: /^personal/i }).uncheck();
  await expect(draft.getByText("Unsaved changes. Save before activating.")).toBeVisible();
  await picture(page, "draft");
  await draft.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible({ timeout: SETTLE });
  const activate = page.getByTestId("employment-profile-activate");
  await activate.getByLabel(/I have checked/).check();
  await activate.getByRole("button", { name: "Activate version 1" }).click();
  await expect(page.getByText("Version 1 is in force from today.")).toBeVisible({ timeout: SETTLE });

  // Give it to the employee.
  const people = page.getByTestId("employment-profile-people");
  const assign = page.getByTestId("employment-profile-assign");
  await assign.getByLabel("Find a person").fill(EMPLOYEE_NAME.split(" ").at(-1)!);
  await assign.getByRole("checkbox", { name: new RegExp(EMPLOYEE_NAME, "i") }).check();
  await expect(assign.getByTestId("employment-profile-impact")).toBeVisible();
  await assign.getByLabel("Reason").fill("Browser check of employment profiles");
  await assign.getByLabel(/I have checked what changes/).check();
  const trail = page.locator("header").getByText("Employment profiles").filter({ visible: true });
  await expect(trail).toHaveCount(1);
  await expect(page.locator("header").getByText(name).filter({ visible: true })).toHaveCount(1);
  await picture(page, "assign");
  await assign.getByRole("button", { name: "Add person" }).click();
  await expect(page.getByText(/^1 person added from/)).toBeVisible({ timeout: SETTLE });
  await expect(page.getByText(/^1 person added from \d{4}-/)).toHaveCount(0);
  await expect(people.getByText("Browser check of employment profiles")).toBeVisible({ timeout: SETTLE });
  await page.setViewportSize({ width: 390, height: 844 });
  await picture(page, "phone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "no sideways scroll on a phone").toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1440, height: 900 });

  // The employee's form: the new names only.
  await signIn(page, EMPLOYEE);
  const mine = await offered(page);
  expect(mine).toContain("Annual leave");
  expect(mine).toContain("Illness leave");
  expect(mine).not.toMatch(/personal|vacation|sick/i);
  const day = week(WEEKS_AHEAD).from;
  const form = page.locator("form").first();
  await form.getByRole("button", { name: /illness leave/i }).click();
  await expect(form.getByText("Send your certificate to HR.")).toBeVisible();
  await picture(page, "form");
  await form.getByLabel("First day").fill(day);
  await form.getByLabel("Last day").fill(day);
  await form.getByRole("button", { name: "Continue" }).click();
  for (let i = 0; i < 6 && !(await form.getByRole("heading", { name: /check your request/i }).isVisible()); i += 1) {
    await form.getByRole("button", { name: "Continue" }).click();
    await page.waitForTimeout(500);
  }
  await page.getByRole("button", { name: "Send request" }).click();
  await page.waitForURL(/\/leave\/(?!new)[a-z0-9]{10,}/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: /illness leave/i }).first()).toBeVisible({ timeout: SETTLE });
  const request = new URL(page.url()).pathname;
  await page.goto("/me/leave");
  await expect(page.getByText("Illness leave").first()).toBeVisible({ timeout: SETTLE });
  expect(await page.locator("aside, main").allInnerTexts().then((all) => all.join("\n"))).not.toMatch(/^(Vacation|Sick)$/m);
  await picture(page, "my-leave");

  // Nobody else changed.
  await signIn(page, OTHER);
  expect(await offered(page)).toBe(othersBefore);

  // Put back: withdraw the request, end the profile.
  await signIn(page, EMPLOYEE);
  await page.goto(request);
  await page.getByText("Withdraw request").first().click();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByText(/Withdrawn/).first()).toBeVisible({ timeout: SETTLE });
  await signIn(page, ADMIN);
  await page.goto("/people/leave/profiles");
  await page.getByRole("link", { name }).click();
  await people.getByRole("button", { name: /^End this profile for/ }).click();
  await people.getByRole("button", { name: "Set last day" }).click();
  await expect(page.getByText(/is under this profile until/)).toBeVisible({ timeout: SETTLE });
  expect(errors).toEqual([]);
});
