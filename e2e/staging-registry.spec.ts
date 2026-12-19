import { expect, test, type Page } from "playwright/test";

/**
 * Administrative Registry on STAGING (staging data only; never production):
 *  - the administrator switches the Registry on
 *  - an employee-only login still cannot open the Registry or its settings
 *  - sets up a reference type in one step, continuing a register kept by
 *    hand (last number 48 → next 049)
 *  - generates two references: 049 and 050, matching the preview
 *  - finds a reference in the register by its subject
 *  - cancels one: it stays in the register (Cancelled tab) and the next
 *    generated reference does not reuse its number
 *  - a format change after issuing needs a confirmation; new references use
 *    it, issued ones keep theirs
 *  - a reference can be deleted (the latest hands its number back)
 *  - the next number can be set back to 1
 *  - a type can be assigned to a named person, then back to everyone
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const EMPLOYEE = process.env.E2E_EMPLOYEE_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !EMPLOYEE || !PASSWORD,
  "staging only",
);
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });

const RUN = Date.now().toString(36).toUpperCase().slice(-6);
const PREFIX = `E2E${RUN}`;
const TYPE = `E2E Note ${RUN}`;
const TYPE_CODE = `N${RUN}`;
const YEAR = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Port_of_Spain", year: "numeric" }).format(new Date());

const issued: string[] = [];

const visible = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function generate(page: Page, subject: string, sep = "/"): Promise<string> {
  await page.goto("/registry/new");
  const typeSelect = page.locator('select[name="referenceTypeId"]').first();
  const value = await typeSelect.evaluate((el, wanted) => {
    const option = [...(el as HTMLSelectElement).options].find((o) => o.text.includes(wanted));
    return option?.value ?? null;
  }, TYPE);
  expect(value, "the new type is offered").not.toBeNull();
  await typeSelect.selectOption(value!);
  const preview = visible(page, "reference-preview");
  await expect(preview).toContainText(`${PREFIX}${sep}${YEAR}${sep}`, { timeout: 15_000 });
  const previewed = ((await preview.textContent()) ?? "").match(new RegExp(`${PREFIX}${sep}${YEAR}${sep}\\d+`))?.[0];
  await page.locator('input[name="subject"]').first().fill(subject);
  await page.locator('textarea[name="description"]').first().fill(`Staging check ${RUN}`);
  await page.getByRole("button", { name: "Generate & Register" }).first().click();
  const reference = (await visible(page, "issued-reference").textContent({ timeout: 20_000 }))!.trim();
  expect(reference).toMatch(new RegExp(`^${PREFIX}${sep}${YEAR}${sep}\\d{3}$`));
  expect(reference, "the preview showed the number that was issued").toBe(previewed);
  return reference;
}

test("the administrator switches the Registry on", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/settings/registry");
  const toggle = page.locator('input[name="enabled"]').first();
  if (!(await toggle.isChecked())) await toggle.check();
  await page.locator('input[name="displayName"]').first().fill("Registry");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByText("Registry is on.").first()).toBeVisible({ timeout: 15_000 });
  await page.goto("/registry");
  await expect(page.getByRole("heading", { name: "Registry" }).first()).toBeVisible();
});

test("an employee-only login cannot open the Registry or its settings once it is on", async ({ page }) => {
  await signIn(page, EMPLOYEE);
  // Pages stream under a loading boundary, so a refusal shows the not-found
  // page with HTTP 200; check what is rendered, not the status code.
  for (const path of ["/registry", "/registry/new", "/settings/registry", "/settings/registry/sequences"]) {
    await page.goto(path);
    await expect(page.getByText("Page not found").first(), path).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Generate & Register" })).toHaveCount(0);
  }
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Registry", exact: true })).toHaveCount(0);
});

test("a reference type is set up in one step, continuing a register kept by hand", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/settings/registry");
  await page.getByRole("button", { name: "Add a reference type" }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/settings\/registry\/types\/new/);
  await page.locator('input[name="name"]').first().fill(TYPE);
  await page.locator('input[name="code"]').first().fill(TYPE_CODE);
  await page.locator('input[name="startsWith"]').first().fill(PREFIX);
  // Calendar year, 3 digits and "/" are the defaults.
  await expect(visible(page, "type-format-preview")).toHaveText(`${PREFIX}/${YEAR}/001`);
  await page.locator('input[name="lastIssued"]').first().fill("48");
  await expect(visible(page, "type-format-preview")).toHaveText(`${PREFIX}/${YEAR}/049`);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: 20_000 });
  const row = page.getByRole("listitem").filter({ hasText: TYPE }).filter({ visible: true }).first();
  await expect(row).toContainText(`${PREFIX}/${YEAR}/049`);
  await expect(row).toContainText("In use");
});

test("two references are issued with consecutive numbers", async ({ page }) => {
  await signIn(page, ADMIN);
  issued.push(await generate(page, `First staging reference ${RUN}`));
  issued.push(await generate(page, `Second staging reference ${RUN}`));
  expect(issued).toEqual([`${PREFIX}/${YEAR}/049`, `${PREFIX}/${YEAR}/050`]);
});

test("the register finds a reference by its subject", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/registry?query=${encodeURIComponent(`Second staging reference ${RUN}`)}`);
  await expect(page.getByText(issued[1]!).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(issued[0]!).filter({ visible: true })).toHaveCount(0);
});

test("a cancelled reference stays in the register and its number is not reused", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto(`/registry?query=${encodeURIComponent(issued[0]!)}`);
  await page.getByRole("link", { name: `Open ${issued[0]!}` }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/registry\/[^/]+$/);
  await page.getByRole("button", { name: "Cancel or void" }).first().click();
  await page.locator('textarea[name="reason"]').first().fill("Withdrawn during the staging check");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel or void" }).click();
  await expect(page.getByText(/cancelled\. The number will not be reissued\./).first()).toBeVisible({ timeout: 15_000 });

  await page.goto(`/registry?view=cancelled&query=${encodeURIComponent(issued[0]!)}`);
  await expect(page.getByText(issued[0]!).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });

  const third = await generate(page, `Third staging reference ${RUN}`);
  expect(Number(third.split("/").pop())).toBe(Number(issued[1]!.split("/").pop()) + 1);
});

test("the register: Status filter, tabs that keep filters, and one More menu (v0.85.0)", async ({ page }) => {
  await signIn(page, ADMIN);
  // Status is a filter now; the cancelled reference is listed, a current one is not.
  await page.goto(`/registry?status=cancelled&query=${encodeURIComponent(PREFIX)}`);
  await expect(page.getByText(issued[0]!).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(issued[1]!).filter({ visible: true })).toHaveCount(0);
  // Only the scope tabs remain; the status lists are not tabs.
  await expect(page.getByRole("link", { name: "Recycle bin", exact: true }).filter({ visible: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Cancelled & superseded", exact: true }).filter({ visible: true })).toHaveCount(0);
  // Switching tab keeps the search and the status.
  await page.getByRole("link", { name: "My references", exact: true }).filter({ visible: true }).first().click();
  await page.waitForURL(/view=mine/);
  expect(page.url()).toContain("status=cancelled");
  expect(page.url()).toContain(`query=${encodeURIComponent(PREFIX)}`);
  // Less frequent actions sit under More; Generate reference stays a button.
  await expect(page.getByRole("button", { name: "Export CSV" })).toHaveCount(0);
  await page.getByTestId("register-more").filter({ visible: true }).first().click();
  await expect(page.getByRole("menuitem", { name: "Register an existing number" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Export this list (CSV)" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "Generate reference" }).or(page.getByRole("button", { name: "Generate reference" })).filter({ visible: true }).first()).toBeVisible();
});

test("changing the format after issuing needs a confirmation and leaves issued references as they were", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/settings/registry");
  await page
    .getByRole("listitem")
    .filter({ hasText: TYPE })
    .filter({ visible: true })
    .first()
    .getByRole("button", { name: "Edit" })
    .click();
  await page.waitForURL(/\/settings\/registry\/types\/[^/]+$/);
  await page.locator('label:has(input[name="separator"][value="-"])').first().click();
  await expect(visible(page, "type-format-preview")).toHaveText(`${PREFIX}-${YEAR}-052`);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByText(/Confirm that new references should use the new format/).first()).toBeVisible({ timeout: 15_000 });
  await page.locator('input[name="confirmChange"]').first().check();
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: 20_000 });

  const fourth = await generate(page, `Fourth staging reference ${RUN}`, "-");
  expect(fourth).toBe(`${PREFIX}-${YEAR}-052`);
  await page.goto(`/registry?query=${encodeURIComponent(issued[1]!)}`);
  await expect(page.getByText(issued[1]!).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
});

test("a reference can be deleted; deleting the latest hands its number back", async ({ page }) => {
  await signIn(page, ADMIN);
  const latest = await generate(page, `Mistake to delete ${RUN}`, "-");
  expect(latest).toBe(`${PREFIX}-${YEAR}-053`);
  await page.goto(`/registry?query=${encodeURIComponent(latest)}`);
  await page.getByRole("link", { name: `Open ${latest}` }).filter({ visible: true }).first().click();
  await page.waitForURL(/\/registry\/[^/]+$/);
  await visible(page, "remove-registryRecord").first().click();
  await expect(page.getByText(/the latest number, so the next reference will use it again/).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await page.waitForURL(/\/registry$/, { timeout: 20_000 });
  await page.goto(`/registry?view=all&query=${encodeURIComponent(`Mistake to delete ${RUN}`)}`);
  await expect(page.getByText(latest).filter({ visible: true })).toHaveCount(0);

  expect(await generate(page, `Replacement ${RUN}`, "-")).toBe(`${PREFIX}-${YEAR}-053`);
});

test("the next number can be set back to 1 on the reference type", async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto("/settings/registry");
  await page
    .getByRole("listitem")
    .filter({ hasText: TYPE })
    .filter({ visible: true })
    .first()
    .getByRole("button", { name: "Edit" })
    .click();
  await page.waitForURL(/\/settings\/registry\/types\/[^/]+$/);
  await page.locator('input[name="nextNumber"]').first().fill("1");
  await expect(visible(page, "type-format-preview")).toHaveText(`${PREFIX}-${YEAR}-001`);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: 20_000 });
  expect(await generate(page, `After the restart ${RUN}`, "-")).toBe(`${PREFIX}-${YEAR}-001`);
});

async function openType(page: Page) {
  await page.goto("/settings/registry");
  await page
    .getByRole("listitem")
    .filter({ hasText: TYPE })
    .filter({ visible: true })
    .first()
    .getByRole("button", { name: "Edit" })
    .click();
  await page.waitForURL(/\/settings\/registry\/types\/[^/]+$/);
}

test("a reference type can be assigned to a named person, and back to everyone (v0.178.0)", async ({ page }) => {
  await signIn(page, ADMIN);
  await openType(page);
  await page.getByText("Only chosen departments and people", { exact: true }).click();
  await expect(page.getByText(/With nothing chosen, everyone who issues references/)).toBeVisible();
  await page.locator("#assign-person-search").fill(EMPLOYEE);
  await page.getByRole("list", { name: "Matching people" }).getByRole("button").first().click();
  const chosen = page.getByRole("list", { name: "People chosen" });
  await expect(chosen.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByText(/^Only 1 person can use/)).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: 20_000 });

  // Saved: the person is still chosen when the type is opened again.
  await openType(page);
  await expect(page.getByRole("list", { name: "People chosen" }).getByRole("listitem")).toHaveCount(1);
  // Registry administrators can still use it.
  expect(await generate(page, `Assigned type ${RUN}`, "-")).toMatch(new RegExp(`^${PREFIX}-${YEAR}-\\d{3}$`));

  // Back to everyone.
  await openType(page);
  await page.getByText("Everyone who issues references", { exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL(/\/settings\/registry$/, { timeout: 20_000 });
  await openType(page);
  await expect(page.getByText(/^Anyone allowed to issue references can use/)).toBeVisible();
});
