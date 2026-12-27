import { expect, test, type Page } from "playwright/test";

/**
 * Days a year from an employment profile, on STAGING (Leave Policy Studio,
 * step 3): HR adds a leave type with no rule of its own, a profile gives it
 * days by service, HR sees who would change and applies one line, and the
 * employee then has those days. The contract form names the profile. The
 * profile is ended and the leave type switched off after.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const EMPLOYEE_ID = process.env.E2E_EMPLOYEE_ID ?? "";
const EMPLOYEE_NAME = process.env.E2E_EMPLOYEE_NAME ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SETTLE = 30_000;

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !EMPLOYEE_ID || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, actionTimeout: 30_000, viewport: { width: 1440, height: 900 } });
test.setTimeout(240_000);

async function signIn(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: SETTLE });
}

const picture = (page: Page, name: string) => page.screenshot({ path: `/out/amounts-${name}.png`, fullPage: true });

test("a profile gives days a year, and a balance changes only when HR applies it", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const stamp = String(Date.now()).slice(-6);
  const leave = `E2E study leave ${stamp}`;
  const profile = `E2E days ${stamp}`;

  await signIn(page, ADMIN);
  await page.goto("/people/leave/types/new");
  await page.locator('[name="code"]').fill(`ST${stamp}`);
  await page.locator('[name="name"]').fill(leave);
  await page.locator('[name="category"]').selectOption("OTHER");
  await page.getByRole("button", { name: /^(Create|Save|Add)/ }).last().click();
  await page.waitForURL(/\/leave\/types\/(?!new)[a-z0-9]{10,}$/, { timeout: SETTLE });
  const settings = new URL(page.url()).pathname;

  await page.goto("/people/leave/profiles");
  const create = page.getByTestId("employment-profile-create");
  await create.locator('input[name="name"]').fill(profile);
  await create.getByRole("button", { name: "Add profile" }).click();
  const draft = page.getByTestId("employment-profile-draft");
  await draft.getByRole("button", { name: `Set days a year for ${leave}` }).click();
  await draft.getByLabel(`${leave}: days a year`).fill("7");
  await draft.getByRole("checkbox", { name: "Less for part of a year" }).first().uncheck();
  await draft.getByRole("button", { name: /^Set days a year for vacation/i }).click();
  await draft.getByLabel(/^vacation.*: days a year$/i).fill("23");
  // A second amount for the same people is refused before it can be saved.
  await draft.getByRole("button", { name: `Set days a year for ${leave}` }).click();
  await draft.getByLabel(`${leave}: days a year`).nth(1).fill("9");
  await expect(draft.getByText(/two amounts fit the same person/)).toBeVisible();
  await expect(draft.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await picture(page, "draft");
  await draft.getByRole("button", { name: `Remove this amount for ${leave}` }).nth(1).click();
  await draft.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible({ timeout: SETTLE });
  await page.setViewportSize({ width: 390, height: 844 });
  await picture(page, "phone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "no sideways scroll on a phone").toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1440, height: 900 });
  const activate = page.getByTestId("employment-profile-activate");
  await activate.getByLabel(/I have checked/).check();
  await activate.getByRole("button", { name: "Activate version 1" }).click();
  await expect(page.getByTestId("employment-profile-history")).toContainText(`${leave}: 7 days a year`, { timeout: SETTLE });

  const assign = page.getByTestId("employment-profile-assign");
  await assign.getByLabel("Find a person").fill(EMPLOYEE_NAME.split(" ").at(-1)!);
  await assign.getByRole("checkbox", { name: new RegExp(EMPLOYEE_NAME, "i") }).check();
  await assign.getByLabel("Reason").fill("Browser check of days a year");
  await assign.getByLabel(/I have checked what changes/).check();
  await assign.getByRole("button", { name: "Add person" }).click();

  // Nothing is ticked, and nothing has changed yet.
  const apply = page.getByTestId("profile-balance-apply");
  const line = apply.getByRole("checkbox", { name: new RegExp(leave) });
  await expect(line).toBeVisible({ timeout: SETTLE });
  await expect(line).not.toBeChecked();
  await expect(apply).toContainText("No balance yet");
  await picture(page, "apply");
  await line.check();
  await apply.getByLabel("Reason").fill("Browser check of days a year");
  await apply.getByRole("button", { name: "Change balance" }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Change", exact: true }).click();
  await expect(page.getByText("1 balance changed.")).toBeVisible({ timeout: SETTLE });
  await expect(apply.getByRole("checkbox", { name: new RegExp(leave) })).toHaveCount(0, { timeout: SETTLE });

  // The contract form says where the days come from and leaves the box empty.
  await page.goto(`/people/employees/${EMPLOYEE_ID}/contracts/new`);
  // The form opens on the hire date, before the profile: the leave type's rule fills the box.
  await expect(page.locator('input[name="vacationLeaveDays"]')).not.toHaveValue("", { timeout: SETTLE });
  await page.getByRole("radio", { name: "Specific date" }).check();
  await page.locator("input#startDate").fill(new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));
  await expect(page.locator('[data-contract-step="leave"]')).toContainText(`"${profile}" employment profile gives 23 days a year`, { timeout: SETTLE });
  await expect(page.locator('input[name="vacationLeaveDays"]')).toHaveValue("");

  await signIn(page, EMPLOYEE);
  await page.goto("/me/leave/new");
  await expect(page.locator("form").first().getByRole("button", { name: new RegExp(leave) })).toContainText("7", { timeout: SETTLE });
  await picture(page, "employee");

  await signIn(page, ADMIN);
  await page.goto("/people/leave/profiles");
  await page.getByRole("link", { name: profile }).click();
  const people = page.getByTestId("employment-profile-people");
  await people.getByRole("button", { name: /^End this profile for/ }).click();
  await people.getByRole("button", { name: "Set last day" }).click();
  await expect(page.getByText(/is under this profile until/)).toBeVisible({ timeout: SETTLE });
  await page.goto(`${settings}/edit`);
  await page.getByLabel("Active", { exact: true }).uncheck();
  await page.locator('main button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname === settings, { timeout: SETTLE });
  expect(errors).toEqual([]);
});
