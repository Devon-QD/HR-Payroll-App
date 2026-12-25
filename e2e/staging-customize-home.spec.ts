import { expect, test, type Page } from "playwright/test";

/**
 * Each person's own Home on STAGING (changes only the test accounts' card
 * choice, and puts every card back):
 *  - a card goes and comes back with its switch, at once and after a reload
 *  - the choice follows the person to another browser, and nobody else's changes
 *  - the switches are only for what that person may see
 *  - whatever is hidden, every row is full and level; nothing overflows
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
// Not E2E_HR_EMAIL: on some copies that is the administrator again.
const HR = process.env.E2E_CASES_HR_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD,
  "staging only",
);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

const sheet = (page: Page) => page.getByTestId("customize-home-sheet");
// A number with something to say is a tile; one with nothing is on the All clear line.
const tiles = (page: Page) => page.locator('.nx-spot-tile:visible, [data-clear-item^="number-"]:visible');
const slot = (page: Page, id: string) => page.locator(`[data-home-card="${id}"]`);

async function signIn(page: Page, email = ADMIN) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  await page.goto("/");
}

async function open(page: Page) {
  await page.getByRole("button", { name: "Customise Home" }).click();
  await expect(sheet(page)).toBeVisible();
}

/** Flips a switch and waits for the server to have it. */
async function flip(page: Page, id: string, on: boolean) {
  const control = page.getByTestId(`home-switch-${id}`);
  await expect(control).toHaveAttribute("aria-checked", String(!on));
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/");
  await control.click();
  await expect(control).toHaveAttribute("aria-checked", String(on));
  expect((await saved).ok()).toBe(true);
}

async function showAll(page: Page) {
  const button = sheet(page).getByRole("button", { name: "Show all" });
  if (await button.isEnabled()) {
    const saved = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/");
    await button.click();
    await saved;
  }
  await expect(button).toBeDisabled();
}

/** Every row of tiles and cards reaches both edges, and its boxes are level. */
async function expectBalanced(page: Page) {
  const problems = await page.evaluate(() => {
    const found: string[] = [];
    for (const selector of [".nx-spot-tiles", ".nx-home-lead", ".nx-home-team-grid", ".nx-home-more"]) {
      const grid = document.querySelector(selector);
      if (!grid) continue;
      // On a phone the lead row steps aside and its cards join the column.
      const frame = getComputedStyle(grid).display === "contents" ? grid.parentElement! : grid;
      const outer = frame.getBoundingClientRect();
      // The edges the cards line up with: inside the page's own side padding.
      const pad = frame === grid ? { paddingLeft: "0", paddingRight: "0" } : getComputedStyle(frame);
      const edge = { left: outer.left + parseFloat(pad.paddingLeft), right: outer.right - parseFloat(pad.paddingRight) };
      const rows = new Map<number, DOMRect[]>();
      for (const child of grid.children) {
        const box = (child.matches(".nx-home-slot") ? (child.querySelector(".nx-home-fold-body:not(:empty)") ?? child.firstElementChild!) : child).getBoundingClientRect();
        if (box.width === 0) continue; // Folded, on a phone.
        const top = Math.round(box.top);
        rows.set(top, [...(rows.get(top) ?? []), box]);
      }
      for (const [top, boxes] of rows) {
        if (Math.abs(Math.min(...boxes.map((b) => b.left)) - edge.left) > 1) found.push(`${selector} ${top}: gap on the left`);
        if (Math.abs(Math.max(...boxes.map((b) => b.right)) - edge.right) > 1) found.push(`${selector} ${top}: gap on the right`);
        if (Math.max(...boxes.map((b) => b.bottom)) - Math.min(...boxes.map((b) => b.bottom)) > 1) found.push(`${selector} ${top}: uneven`);
      }
    }
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth) found.push("page overflows");
    return found;
  });
  expect(problems).toEqual([]);
}

async function shot(page: Page, name: string) {
  await page.waitForTimeout(400);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/customize-home-${name}.png`, fullPage: true });
}

test("a person chooses their own cards, and Home stays balanced", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await signIn(page);
  await open(page);
  await showAll(page);
  await shot(page, "sheet");
  const ids = (
    // Card switches only: the Rotating alerts switches below them are not cards.
    await sheet(page).locator('[data-testid^="home-switch-"]').evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")!))
  ).map((id) => id.replace("home-switch-", ""));
  const numbers = ids.filter((id) => id.startsWith("number-"));
  expect(numbers.length).toBeGreaterThan(3);
  await expect(tiles(page)).toHaveCount(numbers.length);

  try {
    // Hide the numbers one by one: the rest fill the row each time.
    for (let left = numbers.length - 1; left >= 1; left -= 1) {
      await flip(page, numbers[left]!, false);
      await expect(tiles(page)).toHaveCount(left);
      for (const width of [1440, 1100, 820, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await expectBalanced(page);
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    await flip(page, "help", false);
    await expect(slot(page, "help")).toHaveCount(0);
    await expectBalanced(page);
    await sheet(page).getByRole("button", { name: "Done" }).click();
    await expect(sheet(page)).toHaveCount(0);
    await shot(page, "fewer");

    // It is kept, here and in another browser.
    await page.reload();
    await expect(tiles(page)).toHaveCount(1);
    await expect(slot(page, "help")).toHaveCount(0);
    const other = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
    const second = await other.newPage();
    await signIn(second);
    await expect(tiles(second)).toHaveCount(1);
    await other.close();

    // Needs you and Up next go separately, and share one card while both show.
    const needsYou = page.getByTestId("needs-you-focus");
    const widths = async () => {
      for (const width of [1440, 1100, 820, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await expectBalanced(page);
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
    };
    await open(page);
    await flip(page, "needs-you-queue", false);
    await expect(needsYou.locator(".nx-focus-queue")).toHaveCount(0);
    await expect(needsYou.locator(".nx-focus-stage")).toBeVisible();
    await widths();
    await shot(page, "no-up-next");
    await flip(page, "needs-you-queue", true);
    await flip(page, "needs-you-focus", false);
    await expect(needsYou.locator(".nx-focus-stage")).toHaveCount(0);
    await expect(needsYou.locator("h2")).toHaveText("Up next");
    // On its own, each row opens the item itself.
    expect(await needsYou.locator(".nx-focus-queue a[href]").count()).toBeGreaterThan(0);
    await widths();
    await shot(page, "only-up-next");

    // Without either, Coming up joins the lower row.
    await flip(page, "needs-you-queue", false);
    await expect(needsYou).toHaveCount(0);
    await widths();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await flip(page, numbers[0]!, false);
    await page.keyboard.press("Escape");
    await shot(page, "no-needs-you");

    // Everything hidden: Home says so and offers the cards back.
    await open(page);
    for (const id of ids) {
      if ((await page.getByTestId(`home-switch-${id}`).getAttribute("aria-checked")) === "true") await flip(page, id, false);
    }
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("home-empty")).toBeVisible();
    await shot(page, "empty");
    await page.getByRole("button", { name: "Choose cards" }).click();
    await showAll(page);
    await expect(tiles(page)).toHaveCount(numbers.length);
  } finally {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    await open(page);
    await showAll(page);
  }
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await expectBalanced(page);
  await shot(page, "phone");
});

test("the switches are only for what that person may see, and are their own", async ({ page, browser }) => {
  test.skip(!HR, "no HR login on this staging copy");
  expect(HR, "two different people").not.toBe(ADMIN);
  await signIn(page, HR);
  await open(page);
  await showAll(page);
  const offered = await sheet(page).getByRole("switch").evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")!));
  const shownTiles = await tiles(page).count();
  expect(offered.filter((id) => id.startsWith("home-switch-number-")).length).toBe(shownTiles);
  await shot(page, "hr-sheet");

  await flip(page, "needs-you-focus", false);
  const other = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
  const admin = await other.newPage();
  await signIn(admin);
  await expect(admin.locator(".nx-focus-stage")).toBeVisible();
  await other.close();
  await flip(page, "needs-you-focus", true);
  await expect(page.locator(".nx-focus-stage")).toBeVisible();
});
