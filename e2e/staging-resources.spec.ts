import { expect, test, type Page } from "playwright/test";

/**
 * Resources on STAGING: the module's new name and menu groups, and the
 * Overview with figures from both engines and one Needs attention list.
 * Reads only.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
test.setTimeout(120_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("Resources groups assets and stock in one menu, and its Overview opens the records", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets/overview");
  await expect(page.getByRole("heading", { level: 1, name: "Resources" })).toBeVisible({ timeout: 30_000 });

  // Quick actions for the everyday jobs (the admin may do all of them).
  const quick = page.getByTestId("overview-quick-actions");
  for (const label of ["Give out", "Add", "Count"]) {
    await expect(quick.getByRole("button", { name: label, exact: true })).toBeVisible();
  }

  // One list for everything, the registers under it, then what is left of the other pages.
  const menu = page.locator('[data-slot="context-nav"]').filter({ visible: true });
  await expect(menu.getByRole("link", { name: /^All items/ })).toBeVisible();
  await expect(menu.getByRole("group", { name: "Registers", exact: true }).getByRole("link").first()).toBeVisible();
  await expect(menu.getByRole("link", { name: /^Needs attention/ })).toBeVisible();
  for (const gone of ["Asset register", "Stock register", "Find by tag", "Drafts", "Stock requests"]) await expect(menu.getByRole("link", { name: gone, exact: true })).toHaveCount(0);
  for (const [group, links] of [
    ["Track", ["Locations", "Departments", "Stock history", "Verification", "Stocktakes"]],
    ["Work", ["Receive stock", "Issue stock", "Move stock"]],
    ["Manage", ["Reports", "Stock settings", "Asset setup"]],
  ] as const) {
    const g = menu.getByRole("group", { name: group, exact: true });
    for (const name of links) await expect(g.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await expect(menu.getByRole("link", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page");

  // What waits is one list, most urgent first; the Overview shows its first rows.
  await expect(page.getByTestId("overview-figure").first()).toBeVisible();
  await expect(page.getByTestId("overview-attention")).toBeVisible();
  await page.goto("/assets/attention");
  await expect(page.getByRole("heading", { level: 1, name: "Needs attention" })).toBeVisible({ timeout: 30_000 });
  const tones = await page.getByTestId("attention-list").locator("li[data-tone]").evaluateAll((rows) => rows.map((row) => ["now", "soon", "later"].indexOf(row.getAttribute("data-tone") ?? "")));
  expect(tones).toEqual([...tones].sort((a, b) => a - b));
  // The menu's count is the same list, without what can wait.
  const waiting = tones.filter((tone) => tone < 2).length;
  if (waiting) await expect(menu.getByTestId("nav-live-count")).toHaveText(String(waiting), { timeout: 20_000 });
  const reorder = page.getByTestId("attention-list").locator('li[data-kind="supply"]').first();
  if (await reorder.count()) {
    await expect(reorder.getByRole("link").first()).toHaveAttribute("href", /^\/assets\?item=/);
    const start = reorder.locator('[href^="/registry/new?"]').first();
    if (await start.count()) {
      await start.click();
      // Filled in, and nothing is issued until the person says so.
      await expect(page.locator('input[name="subject"]')).toHaveValue(/^Reorder /, { timeout: 30_000 });
      await expect(page.locator('textarea[name="description"]')).not.toHaveValue("");
    }
  }

  // Old addresses keep working.
  await page.goto("/assets");
  await expect(page.getByRole("heading", { level: 1, name: "All items" })).toBeVisible({ timeout: 30_000 });
  await page.goto("/assets/inventory");
  await expect(page.getByRole("heading", { level: 1, name: "All items" })).toBeVisible({ timeout: 30_000 });
});

test("stock to reorder reaches Home's Needs you, and the header dot is not green", async ({ page }) => {
  await signIn(page);
  // Staging carries production's stock: check only when some of it needs ordering.
  await page.goto("/assets/attention");
  await expect(page.getByRole("heading", { level: 1, name: "Needs attention" })).toBeVisible({ timeout: 30_000 });
  const needing = page.getByTestId("attention-list").locator('li[data-kind="supply"]');
  test.skip((await needing.count()) === 0, "no stock at or below its reorder point on this copy");

  await page.goto("/");
  // Since v0.222.0 the header has one status dot instead of count bubbles; the detail is on the card.
  await expect(page.getByTestId("needs-you-focus")).toHaveAttribute("data-item-ids", /(^| )stock-/, { timeout: 30_000 });
  const dot = page.locator('[data-slot="page-header"] [data-testid="home-status-dot"]');
  await expect(dot).toHaveAttribute("data-tone", /^(overdue|upcoming)$/);
  await expect(page.getByRole("link", { name: /^Resources \d+$/ })).toHaveCount(0);
});

test("ask for stock, see it wait for a decision, and withdraw it", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets/inventory/requests");
  await expect(page.getByRole("heading", { level: 1, name: "Stock requests" })).toBeVisible({ timeout: 30_000 });
  const ask = page.getByRole("button", { name: "Ask for stock" }).or(page.getByRole("link", { name: "Ask for stock" })).first();
  test.skip((await ask.count()) === 0, "this login is not linked to an employee, so it cannot ask");
  await ask.click();
  await expect(page).toHaveURL(/\/assets\/inventory\/requests\/new$/);

  const form = page.getByTestId("ask-for-stock");
  const item = form.locator("#ask-item-1");
  await item.selectOption({ index: 1 });
  await form.getByRole("textbox", { name: /How many/ }).first().fill("1");
  await form.locator("#ask-reason").fill("E2E: printer in the test office");
  await form.getByRole("button", { name: "Send the request" }).click();
  await page.waitForURL(/\/assets\/inventory\/requests\/(?!new)[^/?]+$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: /^Stock request REQ-\d{4}-\d+$/ })).toBeVisible();
  await expect(page.getByTestId("request-status")).toHaveText("Waiting for approval");
  // Nobody approves their own request.
  await expect(page.getByTestId("request-actions").getByRole("button", { name: "Approve" })).toHaveCount(0);

  await page.getByTestId("request-actions").getByRole("button", { name: "Withdraw" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Withdraw" }).click();
  await expect(page.getByTestId("request-status")).toHaveText("Withdrawn", { timeout: 20_000 });

  // It stays under Needs attention in the menu.
  await expect(page.locator('[data-slot="context-nav"]').filter({ visible: true }).getByRole("link", { name: /^Needs attention/ })).toHaveAttribute("aria-current", "page");
});

test("assets share the supplier register: the asset form suggests its names", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets/inventory/settings/suppliers");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Assets share this list/)).toBeVisible();
  await page.goto("/assets/new");
  await expect(page.locator("datalist#asset-supplier-names")).toHaveCount(1, { timeout: 30_000 });
});

test("set an available asset aside for someone joining, see it on their joining tab, then stop", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets?status=AVAILABLE");
  const first = page.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true }).first();
  await first.waitFor({ timeout: 30_000 }).catch(() => undefined);
  test.skip((await first.count()) === 0, "no available asset on this copy");
  const assetId = new URL((await first.getAttribute("href"))!, "https://x").searchParams.get("asset");
  await page.goto(`/assets/${assetId}`);
  const form = page.getByTestId("asset-set-aside-form");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  test.skip((await form.count()) === 0, "nobody with an open joining case, or the asset is part of a kit");

  const select = form.locator("#set-aside-for");
  await select.selectOption({ index: 1 });
  await form.getByRole("button", { name: "Set aside" }).click();
  const kept = page.getByTestId("asset-set-aside");
  await expect(kept).toContainText("Kept for", { timeout: 20_000 });

  // Their joining tab lists it.
  const assetUrl = new URL(page.url()).pathname;
  await kept.getByRole("link").first().click();
  await page.waitForURL(/\/people\/employees\/[^/]+\/lifecycle/, { timeout: 30_000 });
  await expect(page.getByTestId("starter-equipment").locator(`a[href="${assetUrl}"]`).first()).toBeVisible({ timeout: 30_000 });

  // Tidy up.
  await page.goto(assetUrl);
  await page.getByTestId("asset-set-aside").getByRole("button", { name: "Stop setting aside" }).click();
  await expect(page.getByTestId("asset-set-aside-form")).toBeVisible({ timeout: 20_000 });
});

test("maintenance: schedule it, record work against it, see it move on, then delete both", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets");
  const first = page.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true }).first();
  await first.waitFor({ timeout: 30_000 }).catch(() => undefined);
  test.skip((await first.count()) === 0, "no asset on this copy");
  const assetId = new URL((await first.getAttribute("href"))!, "https://x").searchParams.get("asset");
  await page.goto(`/assets/${assetId}`);
  const card = page.getByTestId("asset-maintenance");
  await expect(card).toBeVisible({ timeout: 30_000 });

  const name = `E2E service ${Date.now()}`;
  await card.getByRole("button", { name: "Add a schedule" }).click();
  const add = card.getByTestId("schedule-add-form");
  await add.getByLabel("Name").fill(name);
  await add.getByLabel("Every").selectOption("6");
  await add.getByLabel("Next due").fill("2026-01-01");
  await add.getByRole("button", { name: "Add schedule" }).click();
  const schedule = card.getByTestId("maintenance-schedule").filter({ hasText: name });
  await expect(schedule).toContainText(/days overdue/, { timeout: 20_000 });

  await card.getByRole("button", { name: "Record work" }).click();
  const rec = card.getByTestId("maintenance-record-form");
  await rec.getByLabel("What was done").fill(`${name} done`);
  await rec.getByLabel("Cost (optional)").fill("250");
  await rec.getByLabel("Counts for a schedule").selectOption({ label: name });
  await rec.getByRole("button", { name: "Record" }).click();
  await expect(card.getByTestId("maintenance-visit").filter({ hasText: `${name} done` })).toBeVisible({ timeout: 20_000 });
  await expect(schedule).not.toContainText(/overdue/);
  await expect(card).toContainText("Maintenance to date");

  // Tidy up.
  // Edit and Delete are in each row's ⋯ menu, then the shared Delete window (v0.215.0).
  await card.getByTestId("maintenance-visit").filter({ hasText: `${name} done` }).getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(card.getByTestId("maintenance-visit").filter({ hasText: `${name} done` })).toHaveCount(0, { timeout: 20_000 });
  await schedule.getByRole("button", { name: /^More for / }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(schedule).toHaveCount(0, { timeout: 20_000 });
});

test("same model: the asset page lists its twins and adds another with the model's details filled in", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets");
  const first = page.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true }).first();
  await first.waitFor({ timeout: 30_000 }).catch(() => undefined);
  test.skip((await first.count()) === 0, "no asset on this copy");
  const assetId = new URL((await first.getAttribute("href"))!, "https://x").searchParams.get("asset");
  await page.goto(`/assets/${assetId}`);
  await expect(page.getByTestId("asset-summary")).toBeVisible({ timeout: 30_000 });
  const card = page.getByTestId("same-model");
  test.skip((await card.count()) === 0, "this asset has no model recorded");
  await expect(card).toBeVisible();
  // When there are twins, this one is listed among them.
  if ((await card.getByTestId("same-model-row").count()) > 0) await expect(card).toContainText("(this one)");

  await card.getByTestId("add-same-model").click();
  await expect(page).toHaveURL(new RegExp(`/assets/new\\?like=${assetId}`), { timeout: 30_000 });
  await expect(page.getByTestId("asset-like-note")).toBeVisible({ timeout: 30_000 });
  const form = page.getByTestId("asset-form");
  // The model is copied; the serial number is this machine's own, so it starts empty.
  await expect(form.locator('[name="modelName"]')).not.toHaveValue("", { timeout: 10_000 });
  await expect(form.locator('[name="serialNumber"]')).toHaveValue("");
});

test("several of one model: Bulk receive opens filled in, keeps one spelling, and catches repeated serials", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets");
  const first = page.locator('a[href^="/assets?"][href*="asset="]').filter({ visible: true }).first();
  await first.waitFor({ timeout: 30_000 }).catch(() => undefined);
  test.skip((await first.count()) === 0, "no asset on this copy");
  const assetId = new URL((await first.getAttribute("href"))!, "https://x").searchParams.get("asset");
  await page.goto(`/assets/${assetId}`);
  await expect(page.getByTestId("asset-summary")).toBeVisible({ timeout: 30_000 });
  const card = page.getByTestId("same-model");
  test.skip((await card.count()) === 0, "this asset has no model recorded");

  await card.getByTestId("add-several-same-model").click();
  await expect(page).toHaveURL(new RegExp(`/assets/receive\\?like=${assetId}`), { timeout: 30_000 });
  await expect(page.getByTestId("bulk-like-note")).toBeVisible({ timeout: 30_000 });
  const form = page.getByTestId("bulk-receive-form");
  const model = form.getByTestId("bulk-names-model");
  await expect(model).not.toHaveValue("", { timeout: 10_000 });
  const spelling = await model.inputValue();

  // Typed again with other capitals and spaces: the register's spelling comes back.
  await model.fill(`  ${spelling.toLowerCase().replace(/ /g, "  ")} `);
  await form.getByTestId("bulk-serials").click();
  await expect(model).toHaveValue(spelling);
  await expect(form.getByTestId("bulk-names-model-hint")).toHaveAttribute("data-kind", "same");

  // One letter off: "Did you mean …?", and one click puts the register's name back.
  if (spelling.replace(/[^A-Za-z0-9]/g, "").length >= 4) {
    await model.fill(`${spelling}Q`);
    await form.getByTestId("bulk-serials").click();
    const hint = form.getByTestId("bulk-names-model-hint");
    await expect(hint).toHaveAttribute("data-kind", "close");
    await hint.getByRole("button", { name: spelling, exact: true }).click();
    await expect(model).toHaveValue(spelling);
  }

  // Serials: counted as you go; the same one twice (dashes and capitals aside) is caught before sending.
  const stamp = Date.now().toString(36).toUpperCase();
  await form.getByTestId("bulk-serials").fill(`E2E-${stamp}-1\nE2E-${stamp}-2\ne2e ${stamp} 1`);
  await expect(form.getByTestId("bulk-serials-count")).toHaveText("3 serials");
  await expect(form.getByTestId("bulk-serials-problems")).toContainText(`is the same serial as E2E-${stamp}-1`);
  // Sending is refused with the same reason, and nothing goes to review.
  await form.getByRole("button", { name: "Submit for review" }).first().click();
  await expect(page.getByRole("alert").filter({ hasText: "same serial" })).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/assets\/receive/);
  await expect(form.getByTestId("bulk-serials")).not.toHaveValue("");
});

test("Model names lists names written more than one way and writes the chosen spelling", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets/setup/names");
  await expect(page.getByRole("heading", { level: 1, name: "Model names" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("link", { name: "Model names" }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByTestId("name-groups-makes")).toBeVisible();
  await expect(page.getByTestId("name-groups-models")).toBeVisible();

  const group = page.getByTestId("name-group").first();
  test.skip((await group.count()) === 0, "every name is written one way on this copy");
  const apply = group.getByTestId("name-apply");
  // Unticking every spelling to change leaves nothing to save.
  for (const box of await group.getByRole("checkbox").all()) await box.uncheck();
  await expect(apply).toBeDisabled();
  await expect(apply).toHaveText("Tick a spelling to change");
  // Ticking one says how many assets it writes, in the spelling kept.
  await group.getByRole("checkbox").first().check();
  await expect(apply).toHaveText(/^Write \d+ assets? as ".+"$/);
  const before = await page.getByTestId("name-group").count();
  await apply.click();
  await expect(page.getByText(/assets? now says? "/)).toBeVisible({ timeout: 30_000 });
  // A group whose spellings are now one leaves the list.
  await expect.poll(async () => page.getByTestId("name-group").count(), { timeout: 30_000 }).toBeLessThanOrEqual(before);
});

test("Give out several at once opens, and a model with machines on the shelf lists them to hand out", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets/deploy");
  await expect(page.getByRole("heading", { level: 1, name: "Give out several at once" })).toBeVisible({ timeout: 30_000 });
  const models = page.getByTestId("deploy-models").getByRole("link");
  test.skip((await models.count()) === 0, "nothing in store on this copy");
  await models.first().click();
  await expect(page).toHaveURL(/\/assets\/deploy\?like=/, { timeout: 30_000 });
  await expect(page.getByTestId("deploy-form").getByTestId("deploy-row").first()).toBeVisible({ timeout: 30_000 });
});

test("Insights has an Assets and stock side with its own charts, print summary and Excel", async ({ page }) => {
  await signIn(page);
  await page.goto("/reports/insights");
  const sections = page.getByTestId("insights-sections");
  await expect(sections).toBeVisible({ timeout: 30_000 });
  await sections.getByRole("link", { name: "Assets and stock" }).click();
  await expect(page).toHaveURL(/\/reports\/insights\/resources$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Assets and stock insights" })).toBeVisible({ timeout: 30_000 });
  const insights = page.getByTestId("resource-insights");
  await expect(insights.locator("[data-testid^='insights-kpi-']")).toHaveCount(4);
  await expect(insights.getByTestId("insights-kpi-assets-in-service")).toContainText(/Assets in service\s*[\d,]+/);
  await expect(insights.getByTestId("resource-insights-spend")).toBeVisible();
  await expect(insights.getByTestId("resource-insights-stock")).toBeVisible();

  // The period carries over between the two sides.
  await page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "Last year" }).click();
  await expect(page).toHaveURL(/resources\?period=last-year/, { timeout: 30_000 });
  await expect(sections.getByRole("link", { name: "People and payroll" })).toHaveAttribute("href", "/reports/insights?period=last-year");

  await page.goto("/reports/insights/resources/print");
  await expect(page.getByTestId("resource-insights-print")).toBeVisible({ timeout: 30_000 });

  const xlsx = await page.request.get("/reports/insights/resources/export?format=xlsx");
  expect(xlsx.status()).toBe(200);
  expect(xlsx.headers()["content-type"]).toContain("spreadsheetml");
});
