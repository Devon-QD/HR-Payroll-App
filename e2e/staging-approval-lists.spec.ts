import { expect, test, type Page } from "playwright/test";

/**
 * The approval lists and To do decide in place: the panel opens on the row,
 * "Later" leaves it on the list, a number only chooses, and nothing is saved
 * by opening or passing over. The deciding itself is covered by
 * staging-communication (To do) and staging-change-requests (the panel).
 */

const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/approval-lists-${name}.png`, fullPage: true });
};

test("stock requests: the row shows what is left, and Later keeps it on the list", async ({ page }) => {
  await signIn(page);
  await page.goto("/assets/inventory/requests");
  const list = page.getByTestId("stock-to-decide").filter({ visible: true });
  await expect(list).toBeVisible({ timeout: 30_000 });
  await expect(list).toContainText("Left after");
  const buttons = list.getByTestId("decide-row").filter({ visible: true });
  const before = await buttons.count();
  await shot(page, "stock");
  await buttons.first().click();

  const panel = page.getByTestId("home-decision-panel");
  await expect(panel.getByTestId("home-stock-lines")).toBeVisible({ timeout: 20_000 });
  await expect(panel.getByRole("button", { name: "Decline" })).toBeDisabled();
  await shot(page, "stock-panel");
  await page.getByRole("dialog").getByRole("button", { name: "Later" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(buttons).toHaveCount(before);
});

test("to do: the first decision is open, a number only chooses, Later goes on", async ({ page }) => {
  await signIn(page);
  await page.goto("/notifications");
  const rows = page.getByTestId("inbox-list").filter({ visible: true }).locator("a[data-item-key]");
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });
  const total = await rows.count();
  // The seeded stock request is a decision, so one is open without a press.
  await expect(page.getByTestId("inbox-detail").filter({ visible: true })).toBeVisible({ timeout: 20_000 });
  await shot(page, "todo");

  const stock = page.locator('[data-item-key^="stock:"]').filter({ visible: true }).first();
  await stock.click();
  const detail = page.getByTestId("inbox-detail").filter({ visible: true });
  await expect(detail.getByTestId("home-stock-decision")).toBeVisible({ timeout: 20_000 });
  // With one thing waiting there is no run to count.
  const position = page.getByTestId("todo-position").filter({ visible: true });
  if (total > 1) await expect(position).toHaveText(new RegExp(`^\\d+ of ${total}$`));
  else await expect(position).toHaveCount(0);
  await detail.getByTestId("inbox-detail-title").click();
  await page.keyboard.press("1");
  await expect(detail.getByRole("button", { name: "Approve" })).toBeFocused();
  await expect(detail.getByTestId("home-stock-decision")).toBeVisible();
  await shot(page, "todo-stock");

  if (total > 1) {
    await page.getByRole("button", { name: /^(Later|Next)$/ }).filter({ visible: true }).click();
    await expect(page.getByTestId("todo-saved").filter({ visible: true })).toContainText("left for now", { timeout: 20_000 });
  }
  await page.goto("/notifications");
  await expect(rows).toHaveCount(total);
});

test("leave approvals: opens on what is waiting on you", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/leave/approvals");
  await expect(page.getByTestId("leave-approvals-mine").filter({ visible: true })).toBeVisible({ timeout: 30_000 });
  await shot(page, "leave");
  await page.goto("/people/leave/approvals?view=all");
  await expect(page.getByRole("columnheader", { name: "With" }).or(page.getByText("No leave is waiting on any step.")).first()).toBeVisible();
});

test("on a phone the lists and the open decision fit the screen", async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, ignoreHTTPSErrors: true })).newPage();
  await signIn(page);
  for (const [path, name] of [["/notifications", "todo"], ["/assets/inventory/requests", "stock"], ["/people/leave/approvals", "leave"], ["/people/change-requests", "changes"]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
    await shot(page, `phone-${name}`);
  }
  await page.context().close();
});
