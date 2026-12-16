import { expect, test, type Page } from "playwright/test";

/**
 * The People page (/people) after the directory clean-up. Read-only against
 * STAGING (anonymised data); the only request with a side effect is the Excel
 * download, which writes nothing.
 *
 *   1. Tabs: People (current staff, counted), Departments, Former staff. No
 *      "All / Employees" switch while Board members are hidden.
 *   2. Filters sit beside the search box; Clear shows only once something
 *      is set; "/" jumps to the search box.
 *   3. Departments groups everyone the People tab lists.
 *   4. Former staff lists only people who have left.
 *   5. ⋯ → Download Excel saves the list.
 *   6. On a phone each person is a short card with a one-tap Email.
 *   7. HR's Needs attention tab groups open items by kind; choosing one
 *      lists only those people, each item linking to where it is settled.
 *   8. HR's ⋯ on a row offers the record's own screens.
 *   9. The eye opens a quick view; next moves through the list; closing it
 *      leaves the list where it was.
 *  10. Cards shows people as photo cards, and People opens that way again.
 */
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "";
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";
const ALLOW_LOCAL = process.env.E2E_ALLOW_LOCAL === "1";
const SETTLE = 45_000;

test.skip(
  (!/:3443\b/.test(BASE) && !ALLOW_LOCAL) || !ADMIN || !PASSWORD,
  "staging only (needs PLAYWRIGHT_BASE_URL, E2E_ADMIN_EMAIL, E2E_PASSWORD)",
);
test.use({ ignoreHTTPSErrors: true });
test.setTimeout(120_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

function countOf(text: string): number {
  return Number(text.match(/\d+/)?.[0] ?? Number.NaN);
}

test.describe("People directory", () => {
  test.use({ viewport: { width: 1440, height: 1000 } });

  test("tabs, open filters, departments, former staff and Excel", async ({ page }) => {
    await signIn(page);
    await page.goto("/people");
    const tabs = page.getByRole("tablist", { name: "People views" });
    await expect(tabs).toBeVisible({ timeout: SETTLE });
    const peopleTab = page.getByTestId("people-view-people");
    await expect(peopleTab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("people-view-departments")).toBeVisible();
    await expect(page.getByTestId("people-view-former")).toBeVisible();
    await expect(page.getByRole("tab", { name: /^All\b/ })).toHaveCount(0);
    await expect(page.getByText("Staff directory ·").first()).toBeVisible();

    const current = countOf(await peopleTab.innerText());
    expect(current).toBeGreaterThan(0);
    await expect(page.getByTestId("people-count")).toContainText(`${current} `);
    const table = page.getByRole("table", { name: "People directory" });
    await expect(table).toBeVisible();
    // Everyone listed is current staff: no "Left" or "Retired" badges.
    await expect(table.getByTestId("directory-status").filter({ hasText: /Left|Retired|Inactive/ })).toHaveCount(0);
    await expect(table.getByRole("columnheader", { name: /Contract ends/ })).toBeVisible();
    await shot(page, "people-directory");

    // Filters beside the search box; Clear only once something is set.
    await expect(page.getByTestId("list-clear")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Clear" })).toHaveCount(0);
    await page.getByTestId("list-filters-button").click();
    const panel = page.locator("#list-search-filters-panel");
    await expect(panel).toBeVisible();
    await shot(page, "people-filters-open");
    await panel.locator('input[name="departmentId"]').first().check();
    await panel.getByRole("button", { name: "Apply filters" }).click();
    await page.waitForURL((url) => Boolean(url.searchParams.get("departmentId")), { timeout: SETTLE });
    await expect(page.getByTestId("list-filters-button")).toContainText("1");
    await expect(page.getByTestId("list-clear")).toBeVisible();
    await page.getByTestId("list-clear").click();
    await page.waitForURL((url) => !url.searchParams.get("departmentId"), { timeout: SETTLE });

    // "/" jumps to the search box.
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("/");
    await expect(page.getByRole("searchbox", { name: "Search" })).toBeFocused();

    // Departments: every current person, grouped.
    await page.getByTestId("people-view-departments").click();
    await page.waitForURL((url) => url.searchParams.get("view") === "departments", { timeout: SETTLE });
    // The tab is not a filter.
    await expect(page.getByTestId("list-clear")).toHaveCount(0);
    await expect(page.getByTestId("list-filters-button")).toHaveText(/^\s*Filters\s*$/);
    const groups = page.getByTestId("people-department-group");
    await expect(groups.first()).toBeVisible({ timeout: SETTLE });
    let grouped = 0;
    for (const heading of await groups.locator("h2").allInnerTexts()) {
      grouped += Number(heading.match(/(\d+)\s*$/)?.[1] ?? 0);
    }
    expect(grouped).toBe(current);
    // Every department's table has the same column edges, so they line up.
    const edges = await groups.evaluateAll((sections) =>
      sections.map((section) =>
        Array.from(section.querySelectorAll("thead th"))
          .map((th) => Math.round(th.getBoundingClientRect().left))
          .join(","),
      ),
    );
    expect(new Set(edges).size).toBe(1);
    await shot(page, "people-departments");

    // Former staff: only people who have left.
    await page.getByTestId("people-view-former").click();
    await page.waitForURL((url) => url.searchParams.get("view") === "former", { timeout: SETTLE });
    await expect(page.getByTestId("people-view-former")).toHaveAttribute("aria-selected", "true");
    const formerRows = page.getByRole("table", { name: "People directory" }).locator("tbody tr");
    const former = countOf(await page.getByTestId("people-view-former").innerText());
    if (former > 0) {
      await expect(page.getByRole("table", { name: "People directory" }).getByTestId("directory-status").first()).toBeVisible();
    } else {
      await expect(page.getByText("No former staff match.").first()).toBeVisible();
      expect(await formerRows.filter({ has: page.getByTestId("directory-status") }).count()).toBe(0);
    }

    // ⋯ → Download Excel.
    await page.getByTestId("people-view-people").click();
    await page.waitForURL((url) => !url.searchParams.get("view"), { timeout: SETTLE });
    await page.getByTestId("list-options").click();
    const download = page.waitForEvent("download", { timeout: SETTLE });
    await page.getByRole("menuitem", { name: "Download Excel" }).click();
    expect((await download).suggestedFilename()).toMatch(/^people-\d{4}-\d{2}-\d{2}\.xlsx$/);
  });
});

test.describe("Needs attention and row actions", () => {
  test.use({ viewport: { width: 1440, height: 1000 } });

  test("issues filter the list; ⋯ opens the record's screens", async ({ page }) => {
    await signIn(page);
    await page.goto("/people?view=attention");
    const tab = page.getByTestId("people-view-attention");
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: SETTLE });
    const withSomething = countOf(await tab.innerText());
    const issues = page.getByTestId("people-attention-issue");
    if (withSomething > 0) {
      await expect(issues.first()).toBeVisible();
      const first = issues.first();
      const kind = await first.getAttribute("data-kind");
      const people = countOf(await first.innerText());
      await first.click();
      await page.waitForURL((url) => url.searchParams.get("issue") === kind, { timeout: SETTLE });
      await expect(page.getByTestId("people-count")).toContainText(`${people} `);
      const items = page.getByRole("table", { name: "People directory" }).getByTestId("people-attention-items");
      await expect(items.first().getByRole("link").first()).toBeVisible();
    } else {
      await expect(page.getByText("Nothing needs attention.").first()).toBeVisible();
    }
    await shot(page, "people-attention");

    await page.goto("/people");
    const row = page.getByRole("table", { name: "People directory" }).locator("tbody tr").first();
    await row.getByRole("button", { name: /^Actions for / }).click();
    await expect(page.getByRole("menuitem", { name: "Edit details" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Joining and leaving" })).toBeVisible();
    await shot(page, "people-row-actions");
    await page.getByRole("menuitem", { name: "Contracts" }).click();
    await page.waitForURL(/\/people\/employees\/[^/]+\/contracts/, { timeout: SETTLE });
  });
});

test.describe("Quick view and cards", () => {
  test.use({ viewport: { width: 1440, height: 1000 } });

  test("quick view steps through people; cards are remembered", async ({ page }) => {
    await signIn(page);
    await page.goto("/people");
    const table = page.getByRole("table", { name: "People directory" });
    await expect(table).toBeVisible({ timeout: SETTLE });
    await table.getByTestId("quick-view-open").first().click();
    await page.waitForURL((url) => Boolean(url.searchParams.get("person")), { timeout: SETTLE });
    const view = page.getByTestId("person-quick-view");
    await expect(view).toBeVisible();
    await expect(view.getByRole("heading", { name: "Employment" })).toBeVisible();
    await expect(view.getByTestId("quick-view-contact")).toContainText("Phone");
    await expect(view.getByTestId("quick-view-still-open")).toBeVisible();
    await shot(page, "people-quick-view");
    const first = new URL(page.url()).searchParams.get("person");
    await page.getByTestId("quick-view-next").click();
    await page.waitForURL((url) => url.searchParams.get("person") !== first, { timeout: SETTLE });
    await page.keyboard.press("Escape");
    await page.waitForURL((url) => !url.searchParams.get("person"), { timeout: SETTLE });
    await expect(view).toHaveCount(0);

    await page.getByTestId("people-layout-cards").click();
    await page.waitForURL((url) => url.searchParams.get("layout") === "cards", { timeout: SETTLE });
    await expect(page.getByTestId("people-card-grid")).toBeVisible();
    await shot(page, "people-cards");
    await page.goto("/people");
    await expect(page.getByTestId("people-card-grid")).toBeVisible({ timeout: SETTLE });
    await page.getByTestId("people-layout-table").click();
    await expect(page.getByRole("table", { name: "People directory" })).toBeVisible({ timeout: SETTLE });
  });
});

test.describe("Equipment tab", () => {
  test.use({ viewport: { width: 1440, height: 1000 } });

  test("assigning starts from one button under the assigned assets", async ({ page }) => {
    await signIn(page);
    await page.goto("/people");
    const firstRow = page.getByRole("table", { name: "People directory" }).locator("tbody tr").first();
    await expect(firstRow).toBeVisible({ timeout: SETTLE });
    const href = await firstRow.getByRole("link").first().getAttribute("href");
    const id = href?.match(/\/people\/employees\/([^/?]+)/)?.[1];
    expect(id).toBeTruthy();
    await page.goto(`/people/employees/${id}/assets`);
    const open = page.getByRole("button", { name: "Assign equipment" });
    await expect(open).toBeVisible({ timeout: SETTLE });
    // No open fields until asked for.
    await expect(page.getByTestId("assign-equipment-form")).toHaveCount(0);
    await expect(page.getByLabel("Available asset")).toHaveCount(0);
    if (await open.isEnabled()) {
      await open.click();
      await expect(page.getByTestId("assign-equipment-form")).toBeVisible();
      await shot(page, "employee-assign-equipment-open");
      await page.getByRole("button", { name: "Cancel" }).click();
      await expect(page.getByTestId("assign-equipment-form")).toHaveCount(0);
    }
    await shot(page, "employee-assets");
  });
});

test.describe("People directory on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("short cards with a one-tap email", async ({ page }) => {
    await signIn(page);
    await page.goto("/people");
    const cards = page.locator("ul[role=list] > li").filter({ visible: true });
    await expect(cards.first()).toBeVisible({ timeout: SETTLE });
    await shot(page, "people-phone");
    // Was about 165 px with labelled Position / Type / Hire date rows.
    const box = await cards.first().boundingBox();
    expect(box?.height ?? 999).toBeLessThan(160);
    const email = cards.first().getByRole("link", { name: /^Email / });
    if (await email.count()) {
      await expect(email).toHaveAttribute("href", /^mailto:/);
    }
    await shot(page, "people-phone");
  });
});
