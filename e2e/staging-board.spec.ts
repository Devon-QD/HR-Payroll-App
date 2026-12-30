import { expect, test, type Browser, type Page } from "playwright/test";

/**
 * Board members are payroll-only payees (owner decision, 2 Dec 2026).
 * Read-only against STAGING (anonymised data). run-e2e.sh passes the admin
 * login, one Board member's login (an existing account the owner will
 * deactivate separately), the Board members' ids and display names, and the
 * active staff count from the staging database.
 *
 *   1. A Board member's sign-in is refused with a clear message.
 *   2. People hides Board members by default; HR's chip shows them.
 *   3. They are absent from the structure chart, people search and the
 *      dashboard headcount.
 *   4. Payroll → Board members lists them.
 *   5. A Board record shows only the Payroll, Payslips and Assets tabs, and
 *      the HR employee record redirects to it.
 *   6. Board members may hold assets (owner follow-up, 2 Dec 2026): a new
 *      pool asset is lent to a Board member through the searchable picker,
 *      shows on their record's Assets tab, in the asset register report
 *      (holder type Board) and in outstanding returns, and is returned.
 *      This writes to STAGING only (one new asset, one loan and its return).
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const BOARD_EMAIL = process.env.E2E_BOARD_EMAIL ?? "";
const BOARD_IDS = (process.env.E2E_BOARD_IDS ?? "").split(",").filter(Boolean);
const BOARD_NAMES = (process.env.E2E_BOARD_NAMES ?? "").split("|").filter(Boolean);
const STAFF_ACTIVE = process.env.E2E_STAFF_ACTIVE ?? "";
const ASSET_APPROVER = process.env.E2E_ASSET_APPROVER_EMAIL ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const ALLOW_LOCAL = process.env.E2E_ALLOW_LOCAL === "1";
const SETTLE_MS = 45_000;

test.skip(
  (!/:3443\b/.test(BASE) && !ALLOW_LOCAL) ||
    !ADMIN ||
    !PASSWORD ||
    BOARD_IDS.length === 0 ||
    BOARD_NAMES.length === 0,
  "Board checks run against staging (:3443) with the admin login and Board members on file",
);
test.use({ ignoreHTTPSErrors: true });
test.describe.configure({ mode: "serial", timeout: 180_000 });

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
}

async function signedIn(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE });
  const page = await context.newPage();
  await signIn(page, email);
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  return page;
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

function expectNoBoardNames(text: string, where: string) {
  for (const name of BOARD_NAMES) {
    expect(text.includes(name), `${name} should not appear on ${where}`).toBe(false);
  }
}

test("a Board member's sign-in is refused", async ({ browser }) => {
  test.skip(!BOARD_EMAIL, "no Board member with an active login on staging");
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: BASE });
  const page = await context.newPage();
  await signIn(page, BOARD_EMAIL);
  await expect(
    page.getByRole("alert").filter({ hasText: "This account has no access." }),
  ).toBeVisible({
    timeout: SETTLE_MS,
  });
  expect(new URL(page.url()).pathname).toBe("/login");
  // No session cookie came back: the dashboard still sends them to sign in.
  await page.goto("/");
  await page.waitForURL((url) => url.pathname.startsWith("/login"), { timeout: 30_000 });
  await shot(page, "board-login-refused");
  await context.close();
});

test.describe("as HR / administrator", () => {
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    page = await signedIn(browser, ADMIN);
  });

  test.afterAll(async () => {
    await page.context().close();
  });

  test("People hides Board members by default and shows them with the chip", async () => {
    await page.goto("/people?show=all");
    const table = page.getByRole("table", { name: "People directory" });
    await expect(table).toBeVisible({ timeout: SETTLE_MS });
    expectNoBoardNames(await table.innerText(), "People (default)");
    await expect(page.getByRole("tab", { name: /Board members/ })).toHaveCount(0);
    await shot(page, "board-people-default");

    const chip = page.getByTestId("include-board-chip");
    await expect(chip).toHaveAttribute("aria-checked", "false");
    await chip.click();
    await page.waitForURL((url) => url.searchParams.get("includeBoard") === "1", {
      timeout: SETTLE_MS,
    });
    await expect(page.getByTestId("include-board-chip")).toHaveAttribute("aria-checked", "true", {
      timeout: SETTLE_MS,
    });
    // With the chip on, the Board members segment appears; it lists them all.
    await page.getByRole("tab", { name: /Board members/ }).click();
    await page.waitForURL((url) => url.searchParams.get("workforceCategory") === "BOARD", {
      timeout: SETTLE_MS,
    });
    const withBoard = await page.getByRole("table", { name: "People directory" }).innerText();
    for (const name of BOARD_NAMES) {
      expect(withBoard.includes(name), `${name} listed with the chip`).toBe(true);
    }
    await shot(page, "board-people-included");

    // The chip is kept in the URL: reload keeps Board members listed.
    await page.reload();
    await expect(page.getByTestId("include-board-chip")).toHaveAttribute("aria-checked", "true");
  });

  test("Board members are absent from structure, search and dashboard counts", async () => {
    await page.goto("/people/structure/chart");
    await page.waitForLoadState("networkidle");
    expectNoBoardNames(await page.locator("main").innerText(), "the structure chart");
    await shot(page, "board-structure-chart");

    await page.goto("/people/structure");
    await page.waitForLoadState("networkidle");
    expectNoBoardNames(await page.locator("main").innerText(), "the structure page");

    for (const name of BOARD_NAMES) {
      const lastName = name.split(" ").slice(-1)[0] ?? name;
      const response = await page.request.get(
        `/api/people/search?query=${encodeURIComponent(lastName)}`,
      );
      expect(response.ok()).toBe(true);
      const payload = (await response.json()) as { employees: Array<{ id: string }> };
      const ids = payload.employees.map((employee) => employee.id);
      for (const boardId of BOARD_IDS) {
        expect(ids, `search "${lastName}" returns no Board member`).not.toContain(boardId);
      }
    }

    await page.goto("/");
    const tile = page.locator("a[href='/people']").filter({ hasText: "Active people" }).first();
    await expect(tile).toBeVisible({ timeout: SETTLE_MS });
    const tileText = await tile.innerText();
    expect(tileText.toLowerCase()).not.toContain("board");
    if (STAFF_ACTIVE) {
      expect(tileText).toContain(STAFF_ACTIVE);
    }
    await shot(page, "board-dashboard");
  });

  test("Payroll → Board members lists them", async () => {
    await page.goto("/payroll/board");
    const table = page.getByRole("table", { name: "Board members" });
    await expect(table).toBeVisible({ timeout: SETTLE_MS });
    const text = await table.innerText();
    for (const name of BOARD_NAMES) {
      expect(text.includes(name), `${name} on Payroll → Board members`).toBe(true);
    }
    await expect(
      page.getByTestId("board-members-count").filter({ visible: true }),
    ).toContainText(
      `${BOARD_NAMES.length} Board member`,
    );
    await expect(
      // The Finance context panel (docked at desktop widths) lists Board members.
      page.locator("#ec-context-dock").getByRole("link", {
        name: "Board members",
      }),
    ).toBeVisible();
    await shot(page, "board-payroll-list");
  });

  test("a Board record shows only payroll and asset tabs; the HR record redirects to it", async () => {
    const id = BOARD_IDS[0]!;
    await page.goto(`/people/employees/${id}`);
    await page.waitForURL((url) => url.pathname === `/payroll/board/${id}`, {
      timeout: SETTLE_MS,
    });

    const tabs = page.getByRole("navigation", { name: "Board member sections" });
    await expect(tabs).toBeVisible({ timeout: SETTLE_MS });
    const labels = (await tabs.getByRole("link").allInnerTexts()).map((label) => label.trim());
    expect(labels).toEqual(["Payroll", "Payslips", "Assets"]);
    await expect(
      page.locator("[data-slot='record-band']").filter({ visible: true }),
    ).toContainText("Board member");
    for (const absent of ["Leave", "Contracts", "Documents", "Lifecycle"]) {
      await expect(tabs.getByRole("link", { name: absent, exact: true })).toHaveCount(0);
    }
    await shot(page, "board-record-payroll");

    await tabs.getByRole("link", { name: "Payslips" }).click();
    await page.waitForURL((url) => url.pathname === `/payroll/board/${id}/payslips`, {
      timeout: SETTLE_MS,
    });
    await expect(page.getByRole("heading", { name: "Payslips" })).toBeVisible();
    await shot(page, "board-record-payslips");

    // HR tabs of the old record redirect too; the Assets tab to the Board one.
    await page.goto(`/people/employees/${id}/documents`);
    await page.waitForURL((url) => url.pathname === `/payroll/board/${id}`, {
      timeout: SETTLE_MS,
    });
    await page.goto(`/people/employees/${id}/assets`);
    await page.waitForURL((url) => url.pathname === `/payroll/board/${id}/assets`, {
      timeout: SETTLE_MS,
    });
  });

  test("a Board member can hold an asset: assign, record, reports, return", async ({ browser }) => {
    test.skip(!ASSET_APPROVER, "Needs a second assets approver on staging");
    const id = BOARD_IDS[0]!;
    const name = BOARD_NAMES[0]!;
    const model = `Board E2E ${Date.now()}`;

    // Held count before.
    await page.goto(`/payroll/board/${id}/assets`);
    const held = page.getByTestId("board-assets-held").filter({ visible: true });
    await expect(held).toBeVisible({ timeout: SETTLE_MS });
    const heldBefore = Number((await held.innerText()).trim());

    // A new pool asset (staging only): entered as a draft, approved by a
    // second person on the assets team, which creates it.
    await page.goto("/assets/new");
    await page.locator('input[name="manufacturer"]').fill("E2E");
    await page.locator('input[name="modelName"]').fill(model);
    // Once categories are set up (an asset spec may have run first), one is required.
    const category = page.locator('form[data-testid="asset-form"] select[name="categoryDefinitionId"]').first();
    if (await category.count()) {
      const value = await category.evaluate((el) =>
        [...(el as HTMLSelectElement).options].find((o) => o.value && !o.disabled && /other/i.test(o.text))?.value ??
        [...(el as HTMLSelectElement).options].find((o) => o.value && !o.disabled)?.value ?? "",
      );
      if (value) await category.selectOption(value);
    }
    await page.getByRole("button", { name: "Submit for review" }).first().click();
    await page.waitForURL(/submitted=1/, { timeout: SETTLE_MS });
    const approver = await signedIn(browser, ASSET_APPROVER);
    await approver.goto("/assets/attention?view=entries");
    const draft = approver.getByTestId("draft-row").filter({ hasText: model, visible: true }).first();
    await draft.getByRole("button", { name: "Approve and create" }).click();
    await approver.waitForURL((url) => /^\/assets\/[^/]+$/.test(url.pathname) && !/\/(new|drafts|attention)$/.test(url.pathname), {
      timeout: SETTLE_MS,
    });
    const assetPath = new URL(approver.url()).pathname;
    await approver.context().close();
    await page.goto(assetPath);
    await expect(page.getByRole("heading", { name: `E2E ${model}` })).toBeVisible({
      timeout: SETTLE_MS,
    });
    const copyNumber = page
      .getByRole("button", { name: /^Copy asset number / })
      .filter({ visible: true })
      .first();
    const assetNumber = (await copyNumber.getAttribute("aria-label"))
      ?.replace("Copy asset number ", "")
      .trim();
    expect(assetNumber, "asset number on the new asset").toMatch(/^AST-\d+$/);

    // Assign: the picker includes Board members, labelled and searchable.
    await page.getByRole("button", { name: "Give out", exact: true }).filter({ visible: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const select = dialog.getByTestId("asset-assignee-select");
    await expect(select.locator("option", { hasText: "· Board" }).first()).toBeAttached({
      timeout: SETTLE_MS,
    });
    await dialog.getByTestId("asset-assignee-search").fill(`board ${name.split(" ").slice(-1)[0]}`);
    const option = select.locator("option", { hasText: name.split(" ").slice(-1)[0]! }).filter({
      hasText: "· Board",
    });
    await expect(option).toHaveCount(1);
    await select.selectOption(id);
    await expect(dialog.getByTestId("board-holder-chip")).toBeVisible();
    await dialog.getByText("Date, condition and type").click();
    await dialog.locator('select[name="assignmentType"]').selectOption("LOAN");
    const due = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    await dialog.locator('input[name="expectedReturnAt"]').fill(due);
    await dialog.getByRole("button", { name: "Give out" }).click();
    await expect(
      page.locator("[data-slot='record-band']").filter({ visible: true }),
    ).toContainText("Held by Board member", { timeout: SETTLE_MS });

    // The Board record's Assets tab lists it and counts it.
    await page.goto(`/payroll/board/${id}/assets`);
    await expect(page.getByTestId("board-assets-held").filter({ visible: true })).toHaveText(
      String(heldBefore + 1),
      { timeout: SETTLE_MS },
    );
    await expect(page.locator("main").filter({ visible: true })).toContainText(model);
    await shot(page, "board-record-assets");

    // Asset register report, holder type Board.
    await page.goto("/reports/assets/register?holderType=board");
    const registerRow = page.getByRole("row").filter({ hasText: name }).filter({
      hasText: assetNumber!,
    });
    await expect(registerRow.first()).toBeVisible({ timeout: SETTLE_MS });
    await expect(registerRow.first().getByTestId("board-holder-chip")).toBeVisible();
    await page.goto("/reports/assets/register?holderType=staff");
    // (The name stays in the Person filter options; no table row lists it.)
    await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(0);

    // Outstanding returns lists the loan with the Board chip.
    await page.goto("/reports/assets/outstanding-returns?holderType=board");
    const returnRow = page.getByRole("row").filter({ hasText: name });
    await expect(returnRow.first()).toBeVisible({ timeout: SETTLE_MS });
    await expect(returnRow.first().getByTestId("board-holder-chip")).toBeVisible();
    await expect(page.getByTestId("asset-holder-type-filter").filter({ visible: true })).toBeVisible();
    await shot(page, "board-asset-outstanding-returns");

    // Return it from the Board record.
    await page.goto(`/payroll/board/${id}/assets`);
    const returnPanel = page.getByTestId("holder-return-assets").filter({ visible: true });
    const returnButton = returnPanel.locator("li", { hasText: model }).getByRole("button", {
      name: /^Take back /,
    });
    await returnButton.click();
    await expect(page.getByTestId("board-assets-held").filter({ visible: true })).toHaveText(
      String(heldBefore),
      { timeout: SETTLE_MS },
    );
    await page.goto(assetPath);
    await expect(
      page.locator("[data-slot='record-band']").filter({ visible: true }),
    ).toContainText("Available", { timeout: SETTLE_MS });
  });
});
