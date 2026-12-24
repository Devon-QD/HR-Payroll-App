import { expect, test, type Page } from "playwright/test";

const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

/**
 * Quick issue and receive on STAGING (v0.239.0): one search box over model
 * numbers, machines, people and departments; a toner asks for the exact
 * printer it goes into, which is recorded with the issue. Adds one item
 * (archived at the end), one receipt and one issue to staging.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
test.setTimeout(240_000);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

test("quick receive, then issue a toner into the exact printer", async ({ page }) => {
  await signIn(page);

  // Home and the stock register both lead to it.
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Quick issue and receive" }).first()).toBeVisible({ timeout: 30_000 });
  await page.goto("/assets/inventory");
  await page.getByTestId("stock-quick-link").click();
  await expect(page).toHaveURL(/\/assets\/inventory\/quick$/, { timeout: 30_000 });

  // A toner with a model number of its own.
  const stamp = Date.now().toString(36).toUpperCase();
  const model = `QK${stamp}`;
  const name = `E2E quick toner ${stamp}`;
  await page.goto("/assets/inventory/items/new");
  await page.locator("#item-name").fill(name);
  const toner = page.locator("#item-category option", { hasText: "Toner" });
  if (await toner.count()) await page.locator("#item-category").selectOption((await toner.first().getAttribute("value"))!);
  else await page.locator("#item-category").selectOption({ index: 1 });
  await page.locator("#item-brand").fill("HP");
  await page.locator("#item-model").fill(model);
  await page.getByRole("button", { name: "Add item" }).click();
  await page.waitForURL(/\/assets\/inventory\/items\/(?!new)[^/?]+$/, { timeout: 30_000 });
  const itemUrl = page.url();
  const itemId = itemUrl.split("/").pop()!;

  // It goes into one printer (an HP LaserJet when staging has one).
  await page.getByRole("button", { name: "Add a machine" }).click();
  const select = page.locator(`#fit-asset-${itemId}`);
  const printer = select.locator("option", { hasText: "HP LaserJet" });
  const option = (await printer.count()) ? printer.first() : select.locator("option").nth(1);
  const assetId = (await option.getAttribute("value"))!;
  const assetNumber = (await option.textContent())!.trim().split(" ")[0];
  await select.selectOption(assetId);
  await select.locator("xpath=ancestor::form").getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("Added.").first()).toBeVisible({ timeout: 20_000 });

  // Receive in: type the model number, Enter adds it, set 3, post.
  await page.goto("/assets/inventory/quick?mode=receive");
  const quick = page.getByTestId("quick-stock");
  await expect(quick.getByRole("tab", { name: "Receive in" })).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
  const search = quick.locator("#quick-search");
  await search.fill(model.toLowerCase());
  await expect(quick.getByTestId("quick-item").first()).toContainText(name);
  await search.press("Enter");
  const ticket = quick.getByTestId("quick-ticket");
  await ticket.getByLabel(`Quantity of ${name}`).fill("3");
  await ticket.getByTestId("quick-post").click();
  await expect(page.getByText(/^Received: /).first()).toBeVisible({ timeout: 30_000 });
  await expect(ticket.getByText("Nothing on the ticket yet.")).toBeVisible();

  // Issue out (F2 switches): the toner asks which printer it goes into.
  await page.keyboard.press("F2");
  await expect(quick.getByRole("tab", { name: "Issue out" })).toHaveAttribute("aria-selected", "true");
  await search.fill(model);
  await search.press("Enter");
  await expect(ticket.getByTestId("quick-line")).toHaveCount(1);
  const which = ticket.getByTestId("quick-which-machine");
  await expect(which).toBeVisible();
  await expect(ticket.getByTestId("quick-post")).toBeEnabled();
  await ticket.getByTestId("quick-post").click();
  await expect(ticket.getByTestId("quick-error")).toHaveText("Choose the exact machine it goes into.");
  await which.getByTestId("quick-machine-choice").filter({ hasText: assetNumber }).click();
  await expect(ticket.getByTestId("quick-chosen-machine")).toContainText(assetNumber);
  await expect(which).toHaveCount(0);
  await expect(ticket.getByTestId("quick-error")).toHaveCount(0);
  await expect(ticket.getByTestId("quick-line")).toContainText(/\d units? → \d units? after/);

  // Typing the AST number finds the machine too.
  await search.fill(assetNumber);
  await expect(quick.getByTestId("quick-machine").filter({ hasText: assetNumber }).first()).toBeVisible();
  await search.fill("");
  await expect(quick.getByText(`What goes into ${assetNumber}`)).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/quick-issue.png`, fullPage: true });

  // Two of them, posted with Ctrl+Enter; the movement records the exact printer.
  await ticket.getByRole("button", { name: `One more ${name}` }).click();
  await expect(ticket.getByTestId("quick-post")).toHaveText("Issue 2 units");
  await search.focus();
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText(/^Issued: /).first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Open" }).first().click();
  await page.waitForURL(/\/assets\/inventory\/movements\/[^/?]+$/, { timeout: 30_000 });
  await expect(page.getByText(assetNumber).first()).toBeVisible();

  // Tidy up: archive the toner.
  await page.goto(itemUrl);
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible({ timeout: 20_000 });
});
