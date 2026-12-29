import { expect, test, type Page } from "playwright/test";

/**
 * The counter on STAGING: equipment and a supply go out on one ticket to a
 * person, one Undo reverses both, and equipment comes back at Take back.
 * Leaves the asset as it was; adds one item, archived at the end.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000 });
test.setTimeout(240_000);

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/counter-${name}.png`, fullPage: true });
};

test("a piece of equipment and a supply go out together, are undone together, and come back", async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });

  // A supply with stock.
  const name = `E2E counter mouse ${Date.now().toString(36).toUpperCase()}`;
  await page.goto("/assets/inventory/items/new");
  await page.locator("#item-name").fill(name);
  await page.locator("#item-category").selectOption({ index: 1 });
  await page.getByRole("button", { name: "Add item" }).click();
  await page.waitForURL(/\/assets\/inventory\/items\/(?!new)[^/?]+$/, { timeout: 30_000 });
  const itemUrl = page.url();
  await page.goto("/assets/inventory/quick?mode=receive");
  const quick = page.getByTestId("quick-stock");
  const search = quick.locator("#quick-search");
  const ticket = quick.getByTestId("quick-ticket");
  await expect(quick.getByRole("tab", { name: "Receive in" })).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
  await search.fill(name);
  await search.press("Enter");
  await ticket.getByLabel(`Quantity of ${name}`).fill("3");
  await ticket.getByTestId("quick-post").click();
  await expect(page.getByText(/^Received: /).first()).toBeVisible({ timeout: 30_000 });

  // An asset on the shelf, by its number.
  await page.goto("/assets?status=AVAILABLE");
  const row = page.locator('a[href*="asset="]').filter({ visible: true }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  const id = new URL(`https://x${await row.getAttribute("href")}`).searchParams.get("asset")!;
  await page.goto(`/assets/${id}`);
  // The page arrives in parts: its number is there once the asset itself is.
  await expect(page.locator("main").getByText(/AST\s?-\s?\d+/).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  const number = (await page.locator("body").innerText()).match(/AST\s?-\s?\d+/)![0].replace(/\s/g, "");

  const fill = async () => {
    await page.goto("/assets/inventory/quick");
    await expect(quick.getByRole("tab", { name: "Issue out" })).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
    await search.fill(number);
    await quick.getByTestId("quick-asset").filter({ hasText: number }).click();
    await search.fill(name);
    await quick.getByTestId("quick-item").first().click();
    await expect(ticket.getByTestId("quick-piece")).toContainText(number);
    await expect(ticket.getByTestId("quick-line")).toHaveCount(1);
  };
  await fill();
  await ticket.getByTestId("quick-post").click();
  await expect(ticket.getByTestId("quick-error")).toHaveText("Choose the person who is taking the equipment.");
  await search.fill("a");
  await quick.getByTestId("quick-person").first().click();
  const person = (await ticket.getByTestId("quick-chosen-person").innerText()).split(" (")[0].trim();
  await expect(ticket.getByTestId("quick-post")).toHaveText("Give out 1 asset and 1 unit");
  await shot(page, "ticket");
  await ticket.getByTestId("quick-post").click();
  await expect(page.getByText(new RegExp(`^Given out: ${number} and `)).first()).toBeVisible({ timeout: 30_000 });
  await page.goto(`/assets/${id}`);
  await expect(page.getByText(person).first()).toBeVisible({ timeout: 20_000 });

  // One Undo puts both back.
  await page.goto("/assets/inventory/quick");
  const mine = quick.getByTestId("quick-today-ticket").first();
  await expect(mine).toContainText(number);
  await shot(page, "today");
  await expect(async () => {
    await mine.getByRole("button", { name: /^Undo / }).click({ timeout: 2_000 });
    await expect(mine.getByRole("button", { name: "Yes, undo all of it" })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await mine.getByRole("button", { name: "Yes, undo all of it" }).click();
  await expect(page.getByText("Undone. Everything on the ticket is back.").first()).toBeVisible({ timeout: 30_000 });
  await expect(mine).toContainText("undone");
  await search.fill(name);
  await expect(quick.getByTestId("quick-item").first()).toContainText(/3 \S+ here/);

  // Out again, then back over the counter, from the person, on a phone.
  await fill();
  await search.fill(person);
  await quick.getByTestId("quick-person").first().click();
  await ticket.getByTestId("quick-post").click();
  await expect(page.getByText(new RegExp(`^Given out: ${number} and `)).first()).toBeVisible({ timeout: 30_000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/assets/inventory/quick?mode=return");
  await expect(quick.getByRole("tab", { name: "Take back" })).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
  await search.fill(person);
  await quick.getByTestId("quick-person").first().click();
  await quick.getByTestId("quick-held").getByTestId("quick-asset").filter({ hasText: number }).click();
  await expect(ticket.getByLabel(`What happens to ${number}`)).toHaveValue("AVAILABLE");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await shot(page, "take-back-phone");
  await ticket.getByTestId("quick-post").click();
  await expect(page.getByText(`Taken back: ${number}.`, { exact: false }).first()).toBeVisible({ timeout: 30_000 });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(itemUrl);
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible({ timeout: 20_000 });
});
