import { expect, test, type Page } from "playwright/test";

/**
 * Home's decision card for a personal details change and a joining task, on
 * STAGING (writes disposable staging data). run-e2e.sh sets up both each run:
 * a change that asks for the address already on file (approving it changes
 * nothing), and a task given to the admin. Both are acted on in the side
 * panel without leaving Home, and both items then go.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
test.describe.configure({ mode: "serial" });

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-cards-more-${name}.png`, fullPage: true });
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** Bring one item into focus on Needs you, then open it in the side panel. */
async function openOnHome(page: Page, itemId: string) {
  await page.goto("/");
  const card = page.getByTestId("needs-you-focus");
  await expect(card).toBeVisible();
  await expect(card, "run-e2e.sh sets this item up").toHaveAttribute("data-item-ids", new RegExp(`(^|\\s|,)${itemId}($|\\s|,)`));
  const open = card.locator(`[data-item-id="${itemId}"]`);
  for (let turn = 0; turn < 40 && !(await open.isVisible()); turn += 1) {
    await card.getByRole("button", { name: "Later" }).click();
  }
  await expect(open).toBeVisible();
  await open.click();
  const panel = page.getByTestId("home-decision-panel");
  await expect(panel).toBeVisible({ timeout: 30_000 });
  return panel;
}

/** Saved: the panel says so and opens the next decision (or closes after the only one). */
async function savedFromHome(page: Page) {
  const panel = page.getByTestId("home-decision-panel");
  const saved = page.getByTestId("home-decision-saved");
  await expect.poll(async () => (await saved.count()) > 0 || (await panel.count()) === 0, { timeout: 30_000 }).toBe(true);
  if (await panel.count()) {
    await expect(saved).toContainText("Saved:");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  }
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("HR approves a personal details change from Home", async ({ page }) => {
  test.setTimeout(180_000);
  const itemId = "change-e2e-home-change";
  const panel = await openOnHome(page, itemId);
  const url = page.url();
  await expect(panel.getByTestId("home-change-lines")).toContainText("Address");
  await expect(page.getByRole("link", { name: "Open the full page" })).toHaveAttribute("href", "/people/change-requests");
  await shot(page, "change");
  await panel.getByRole("button", { name: "Approve", exact: true }).click();

  await savedFromHome(page);
  expect(page.url()).toBe(url);
  await page.reload();
  await expect(page.locator(`[data-item-id="${itemId}"]`)).toHaveCount(0);
  await expect(page.getByTestId("needs-you-focus")).not.toHaveAttribute("data-item-ids", new RegExp(itemId));
});

test("a joining task is marked done from Home", async ({ page }) => {
  test.setTimeout(180_000);
  const itemId = "lifecycle-e2e-home-task";
  const panel = await openOnHome(page, itemId);
  await expect(panel).toContainText("Staging test: hand over the welcome pack");
  await expect(panel.getByTestId("home-task-text")).toContainText("Do this, then mark it done.");
  await shot(page, "task");
  await panel.getByRole("button", { name: "Mark done" }).click();

  await savedFromHome(page);
  await page.reload();
  await expect(page.locator(`[data-item-id="${itemId}"]`)).toHaveCount(0);
});
