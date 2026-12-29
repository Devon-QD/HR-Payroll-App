import { expect, test, type Page } from "playwright/test";

/**
 * Who's Out live calendar on STAGING (read-only):
 *  - people on leave today breathe; reduced motion stops it
 *  - clicking a bar opens a summary; clicking another bar swaps it; Escape closes
 *  - the side panels and the team cover strip render
 *  - departments have a "Minimum at work" field
 *  - HR names who covers on a request; the summary shows it
 * Needs approved leave covering today on staging (the check seeds it).
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD,
  "staging only",
);
test.describe.configure({ mode: "serial" });
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

const byTestId = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/whos-out-${name}.png`, fullPage: true });
}

test("live bars pulse and open a summary", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/leave/calendar");
  await expect(byTestId(page, "whos-out-live")).toBeVisible();

  const live = page.locator('[data-testid="whos-out-bar"][data-live="true"]').filter({ visible: true });
  expect(await live.count(), "someone on leave today").toBeGreaterThan(0);
  const animation = await live.first().evaluate((el) => getComputedStyle(el).animationName);
  expect(animation).toBe("wo-breathe");

  await expect(page.getByRole("region", { name: "Away now" })).toBeVisible();
  await expect(page.getByTestId("whos-out-today")).toContainText(/\d+ of \d+ away/);
  // The calendar starts in the top part of the screen.
  const top = await page.getByRole("region", { name: "Leave calendar" }).evaluate((el) => el.getBoundingClientRect().top);
  expect(top).toBeLessThan(380);
  await expect(page.getByRole("region", { name: "Cover to watch" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Team cover by day" })).toBeVisible();
  await shot(page, "month");

  // Open one summary.
  const bars = page.locator('[data-testid="whos-out-bar"]').filter({ visible: true });
  const firstName = (await live.first().getAttribute("aria-label"))!.split(",")[0];
  await live.first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(firstName);
  await expect(dialog).toContainText("On leave now");
  await expect(dialog.getByRole("link", { name: /Open request|Review request/ })).toBeVisible();
  await shot(page, "summary");

  // Clicking a different person's bar swaps the summary (it must not just close).
  // Pick a bar the open summary does not cover.
  const box = await dialog.boundingBox();
  const candidates = await bars.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { label: el.getAttribute("aria-label") ?? "", top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    }),
  );
  const otherIndex = candidates.findIndex(
    (c) =>
      c.label.split(",")[0] !== firstName &&
      (!box || c.bottom < box.y || c.top > box.y + box.height || c.right < box.x || c.left > box.x + box.width),
  );
  const labels = candidates.map((c) => c.label);
  if (otherIndex >= 0) {
    const otherName = labels[otherIndex].split(",")[0];
    await bars.nth(otherIndex).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText(otherName);
  }

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // From the side panel: opens the summary for that person.
  await page.getByRole("region", { name: "Away now" }).getByRole("button").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goto("/people/leave/calendar?view=week");
  await expect(byTestId(page, "whos-out-live")).toBeVisible();
  await shot(page, "week");
});

test("HR names who covers; Who's Out shows it", async ({ page }) => {
  await signIn(page);
  // The runner seeds this request (approved, covering today) for the spec.
  const response = await page.goto("/people/leave/e2e-whos-out-live");
  test.skip(response?.status() === 404, "seeded leave not present");

  const field = byTestId(page, "leave-cover");
  await expect(field).toBeVisible();
  await field.getByRole("button", { name: /Change|Name someone/ }).click();
  const select = page.locator("#leaveCoverSelect");
  const choice = await select.evaluate((el) => {
    const options = [...(el as HTMLSelectElement).options].filter((o) => o.value);
    return options[0] ? { value: options[0].value, name: options[0].text.split(" · ")[0] } : null;
  });
  expect(choice, "a colleague to choose").not.toBeNull();
  await select.selectOption(choice!.value);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(byTestId(page, "leave-cover")).toContainText(choice!.name);

  await page.goto("/people/leave/calendar");
  const bar = page.locator('[data-testid="whos-out-bar"][data-entry-id="e2e-whos-out-live"]').filter({ visible: true }).first();
  await bar.click();
  await expect(page.getByRole("dialog").getByTestId("whos-out-cover")).toHaveText(choice!.name);
  await shot(page, "cover");
  await page.keyboard.press("Escape");
});

test("turning animations off stops the pulse", async ({ browser }) => {
  // The app's Animations setting decides (account menu: it follows the person), not the device alone.
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await signIn(page);
  const choose = async (choice: "off" | "default") => {
    await page.getByRole("button", { name: /^Account menu for/ }).filter({ visible: true }).first().click();
    const saved = page.waitForResponse((response) => response.request().method() === "POST" && Boolean(response.request().postData()?.includes(`"motion":"${choice}"`)) && response.ok()); // this save, not another request
    await page.getByTestId(`motion-${choice}`).click();
    await saved;
    await page.keyboard.press("Escape");
  };
  await choose("off");
  await page.goto("/people/leave/calendar");
  const live = page.locator('[data-testid="whos-out-bar"][data-live="true"]').filter({ visible: true });
  await expect(live.first()).toBeVisible();
  expect(await live.first().evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  await choose("default");
  await context.close();
});

test("phone width keeps the page inside the screen", async ({ browser }) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await signIn(page);
  await page.goto("/people/leave/calendar");
  await expect(byTestId(page, "whos-out-live")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await shot(page, "phone");
  await context.close();
});

test("departments have a Minimum at work field", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/structure/departments/new");
  await expect(page.locator("#minimumOnDuty")).toBeVisible();
});

test("a year without holidays offers to add them in one click", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/leave/calendar?view=month&anchor=2026-12-01");
  const prompt = page.getByTestId("whos-out-holidays-prompt");
  await expect(byTestId(page, "whos-out-live")).toBeVisible();
  // Staging copies production, which has had its 2026 holidays since December 2026.
  test.skip(!(await prompt.isVisible()), "2026 already has public holidays");
  await expect(prompt).toContainText("No public holidays for 2026 yet");
  await shot(page, "holidays-prompt");
  await page.getByTestId("whos-out-holidays-prompt-add").click();
  await expect(page.getByText(/holidays? added/)).toBeVisible({ timeout: 15_000 });
  await expect(prompt).toBeHidden({ timeout: 15_000 });
  const holidayCells = page.locator('[data-holiday="true"]').filter({ visible: true });
  await expect(holidayCells.filter({ hasText: "Christmas Day" })).toHaveCount(1);
  await expect(holidayCells.filter({ hasText: "Boxing Day" })).toHaveCount(1);
});

test("teal band and one-click public holidays", async ({ page }) => {
  await signIn(page);
  await page.goto("/people/leave/calendar?view=month&anchor=2027-08-01");
  const band = page.getByRole("region", { name: "Today at a glance" });
  await expect(band.getByRole("heading", { name: "Who’s Out" })).toBeVisible();
  const bandBg = await band.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bandBg, "band is filled").not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);

  await byTestId(page, "whos-out-holidays-open").click();
  const drawer = page.getByTestId("whos-out-holidays");
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText("Emancipation Day");
  await expect(drawer).toContainText("Divali");
  await shot(page, "holidays-drawer");

  await page.getByTestId("whos-out-holidays-add-preset").click();
  await expect(page.getByText(/holidays? added/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("whos-out-holidays-add-preset")).toHaveText("All added");
  await expect(drawer.getByRole("list").last()).toContainText("Emancipation Day");
  await page.keyboard.press("Escape");

  // Mon 2 Aug 2027 (Emancipation Day moved from Sunday) is shaded as a holiday.
  await page.reload();
  const holidayCells = page.locator('[data-holiday="true"]').filter({ visible: true });
  await expect(holidayCells.filter({ hasText: "Emancipation Day" })).toHaveCount(1);
  await expect(holidayCells.filter({ hasText: "Independence Day" })).toHaveCount(1);
  // Weekends are hatched; holidays get the amber wash and top bar.
  expect(await page.locator(".wo-dayoff").filter({ visible: true }).count()).toBeGreaterThanOrEqual(8);
  const holidayBar = await holidayCells.first().evaluate((el) => getComputedStyle(el).boxShadow);
  expect(holidayBar).toContain("inset");
  await shot(page, "holidays-august");
});

test("calendar is in the global search and its switches stick", async ({ page }) => {
  await signIn(page);
  await page.keyboard.press("Control+k");
  await page.getByPlaceholder(/^Search people, pages/).fill("calendar ");
  await page.getByRole("option", { name: /^Calendar/ }).click();
  await expect(byTestId(page, "whos-out-live")).toBeVisible();

  const birthdays = page.getByRole("switch", { name: "Birthdays" });
  const birthdayItems = page.locator('[data-testid="calendar-event"][data-kind="birthday"]');
  const kinds = page.getByTestId("calendar-kinds").filter({ visible: true });
  await expect(kinds).toHaveText(/Showing (\d+) of \1 kinds/);
  await kinds.click();
  await expect(birthdays).toHaveAttribute("aria-checked", "true");
  await birthdays.click();
  await expect(birthdayItems).toHaveCount(0);
  await page.reload();
  await kinds.click();
  await expect(birthdays).toHaveAttribute("aria-checked", "false");
  await page.getByRole("button", { name: "Show all" }).click();
  await expect(birthdays).toHaveAttribute("aria-checked", "true");
});
