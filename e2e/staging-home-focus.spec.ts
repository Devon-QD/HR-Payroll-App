import { expect, test, type Page } from "playwright/test";

/**
 * Home's Needs you card on STAGING (read-only):
 *  - one item in focus, at most five in the queue, the same height throughout
 *  - Later and the queue change what is in focus without closing anything
 *  - opening an item and coming back leaves it in the list
 *  - Reduce motion stops the slide; nothing overflows on a phone
 *  - similar items (probations; run-e2e.sh sets three up) take turns in focus,
 *    stop for the pointer, the keyboard and Reduce motion, and move by hand
 *  - Settings decides which kinds take turns, and how close their date must be
 *    (changes the staging setting, then puts the default back)
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(
  !/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD,
  "staging only",
);
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });

const card = (page: Page) => page.getByTestId("needs-you-focus").filter({ visible: true });
const title = (page: Page) => card(page).locator('[data-state="current"] .nx-focus-title');

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-focus-${name}.png`, fullPage: true });
}

test("Home shows one decision at a time and nothing closes by looking at it", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  const queue = card(page).locator(".nx-focus-next");
  expect(await queue.count(), "staging has at least two things waiting").toBeGreaterThan(0);
  expect(await queue.count()).toBeLessThanOrEqual(5);
  const height = (await card(page).boundingBox())!.height;
  expect(height).toBeLessThan(420);
  // No broken photos, and the number tiles share one row.
  // Staging's photos are placeholders that can't load; initials replace them once the page is interactive.
  const broken = () => page.locator("main .nx-person-avatar img").evaluateAll((imgs) =>
    (imgs as HTMLImageElement[]).filter((img) => img.complete && img.naturalWidth === 0).length,
  );
  await expect.poll(broken).toBe(0);
  const tileTops = await page.locator(".nx-spot-tile").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tileTops).size).toBeLessThanOrEqual(1);
  const actionTops = await page.locator(".nx-home-actions > li").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(actionTops).size).toBeLessThanOrEqual(1);
  // The header has one status dot, no count bubbles: staging has things waiting, so it is not green.
  const status = page.locator('[data-slot="page-header"] [data-testid="home-status-dot"]');
  await expect(status).toHaveCount(1);
  await expect(status).toHaveAttribute("data-tone", /^(overdue|upcoming)$/);
  await expect(page.locator('[data-slot="page-header"] a.rounded-full')).toHaveCount(0);
  // The photo never shrinks beside a long name, so the gap to the words holds.
  const gap = await card(page).locator('.nx-focus-item[data-state="current"]').evaluate((item) => {
    const photo = item.querySelector(".nx-person-avatar")!.getBoundingClientRect();
    return Math.round(item.querySelector(".nx-focus-words")!.getBoundingClientRect().left - photo.right);
  });
  expect(gap).toBeGreaterThanOrEqual(16);
  await page.waitForTimeout(400);
  await shot(page, "desktop");

  // The pointer on the card stops similar items taking turns.
  await title(page).hover();
  const first = await title(page).innerText();
  const seeAll = await card(page).getByRole("link", { name: /See all/ }).innerText();
  await card(page).getByRole("button", { name: "Later" }).click();
  await expect(title(page)).not.toHaveText(first);
  expect((await card(page).boundingBox())!.height).toBe(height);

  // Put off until tomorrow: still counted, still put off after a reload, and it can come back.
  const later = page.getByTestId("needs-you-later");
  await expect(later).toContainText("1 put off until tomorrow");
  await expect(card(page).getByRole("link", { name: /See all/ })).toHaveText(seeAll);
  await page.reload();
  await expect(title(page)).not.toHaveText(first);
  await later.getByRole("button", { name: "Bring back" }).click();
  await expect(later).toHaveCount(0);

  const picked = (await queue.first().locator(".truncate").innerText()).trim();
  await queue.first().click();
  await expect(title(page)).toHaveText(picked);

  // Open the item in focus, come back: it is still waiting.
  await page.reload();
  await expect(title(page)).toHaveText(first);
  // Leave and probation items open Home's side panel; the rest open their page.
  const primary = card(page).locator(".nx-focus-stage a, .nx-focus-stage [data-item-id]").first();
  if (await primary.getAttribute("data-item-id")) {
    await primary.click();
    await expect(page.getByTestId("home-decision-panel")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("home-decision-panel")).toHaveCount(0);
    await page.reload();
  } else {
    await primary.click();
    await page.waitForURL((url) => url.pathname !== "/");
    await page.goto("/");
  }
  await expect(title(page)).toHaveText(first);
  await expect(card(page).getByRole("link", { name: /See all/ })).toHaveText(seeAll);

  const comingUp = page.getByTestId("dashboard-coming-up");
  if (await comingUp.count()) {
    expect((await comingUp.boundingBox())!.height).toBe(height);
    // The week strip picks one day, and All dates brings the whole list back.
    const rows = comingUp.locator(".nx-coming-list > li");
    const all = await rows.count();
    const busy = comingUp.locator(".nx-coming-day:has(.nx-coming-day-dot[data-on])").first();
    if (await busy.count()) {
      await busy.click();
      await expect(busy).toHaveAttribute("aria-pressed", "true");
      expect(await rows.count()).toBeGreaterThan(0);
      expect(await rows.count()).toBeLessThanOrEqual(all);
      await comingUp.getByRole("button", { name: "All dates" }).click();
      await expect(rows).toHaveCount(all);
    }
    await comingUp.getByRole("link", { name: "Open calendar" }).click();
    await page.waitForURL("**/people/leave/calendar");
    await page.goto("/");
  }

  await page.evaluate(() => document.documentElement.setAttribute("data-reduce-motion", ""));
  expect(
    await card(page).locator('[data-state="current"] .nx-focus-title').evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");

  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(0);
  await shot(page, "phone");
});

const TURN = 5_500;
const position = (page: Page) => card(page).locator(".nx-focus-position");
const button = (page: Page, name: string) => card(page).getByRole("button", { name, exact: true });

/** Puts a probation in focus, then lets go of the card so turns can start. */
async function openProbations(page: Page) {
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  if (!/probation/.test(await title(page).innerText())) {
    await card(page).locator(".nx-focus-next", { hasText: "probation" }).first().click();
    await button(page, "Show similar items in turn").click();
  }
  await page.mouse.move(2, 2);
  await expect(title(page)).toContainText("probation");
  await expect(position(page)).toHaveText(/^\d of ([3-9]|\d\d)$/);
}

test("similar items take turns in focus without moving the page", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await openProbations(page);
  const layout = () =>
    page.evaluate(() =>
      [".nx-focus", ".nx-focus-stage", ".nx-focus-turns", ".nx-focus-queue", ".nx-home-actions"].map((selector) => {
        const box = document.querySelector(selector)?.getBoundingClientRect();
        return box ? [box.top, box.left, box.width, box.height].map(Math.round) : null;
      }),
    );
  // A link, or the button that opens Home's side panel (it carries the link as data-href).
  const open = () => card(page).locator(".nx-focus-stage a, .nx-focus-stage [data-item-id]").first();
  const openHref = async () => (await open().getAttribute("href")) ?? (await open().getAttribute("data-href"));

  const before = await layout();
  const upNext = await card(page).locator(".nx-focus-queue").allInnerTexts();
  const firstName = await title(page).innerText();
  const firstHref = await openHref();
  await expect(title(page)).not.toHaveText(firstName, { timeout: TURN + 5_000 });
  await expect(title(page)).toContainText("probation");
  expect(await openHref(), "each item has its own link").not.toBe(firstHref);
  await expect(open()).toHaveAttribute("aria-label", new RegExp((await title(page).innerText()).split("'s ")[0]));
  expect(await layout()).toEqual(before);
  expect(await card(page).locator(".nx-focus-queue").allInnerTexts()).toEqual(upNext);
  // Only the one in focus is there for a screen reader, and turns are not announced.
  await expect(card(page).locator(".nx-focus-item:not([aria-hidden])")).toHaveCount(1);
  await expect(card(page).locator(".nx-focus-live")).toHaveAttribute("aria-live", "off");

  // The pointer, then the keyboard, hold it still.
  await title(page).hover();
  const hovered = await title(page).innerText();
  await page.waitForTimeout(TURN + 1_500);
  await expect(title(page)).toHaveText(hovered);
  await open().focus();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(TURN + 1_500);
  await expect(title(page)).toHaveText(hovered);
  await expect(card(page).locator(".nx-focus-live")).toHaveAttribute("aria-live", "polite");

  // By hand, with the keyboard: one on, one back, and it stays there.
  const at = await position(page).innerText();
  await button(page, "Next similar item").press("Enter");
  await expect(position(page)).not.toHaveText(at);
  await button(page, "Previous similar item").press("Enter");
  await expect(title(page)).toHaveText(hovered);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.waitForTimeout(TURN + 1_500);
  await expect(title(page)).toHaveText(hovered);

  // Play starts the turns again, even with focus still on the button.
  await button(page, "Show similar items in turn").press("Enter");
  await expect(title(page)).not.toHaveText(hovered, { timeout: TURN + 5_000 });
});

test("with animations off similar items wait to be moved by hand", async ({ page }) => {
  test.setTimeout(90_000);
  await signIn(page);
  // The account menu's own choice, as the server renders it.
  await page.context().addCookies([
    { name: "nx-motion", value: "off", url: new URL(page.url()).origin },
  ]);
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-reduce-motion", "");
  if (!/probation/.test(await title(page).innerText())) {
    await card(page).locator(".nx-focus-next", { hasText: "probation" }).first().click();
  }
  await page.mouse.move(2, 2);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const still = await title(page).innerText();
  await expect(button(page, "Stop showing items in turn")).toHaveCount(0);
  await page.waitForTimeout(TURN + 1_500);
  await expect(title(page)).toHaveText(still);
  await button(page, "Next similar item").click();
  await expect(title(page)).not.toHaveText(still);

  // Opened on a phone: moving on changes neither the height nor the width.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  if (!/probation/.test(await title(page).innerText())) {
    await card(page).locator(".nx-focus-next", { hasText: "probation" }).first().click();
  }
  const height = (await card(page).boundingBox())!.height;
  await button(page, "Next similar item").click();
  expect((await card(page).boundingBox())!.height).toBe(height);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(0);
});

const KINDS = ["probation", "contracts", "leave", "lifecycle", "changes", "approvals", "payroll", "assets"];

/** Home → ⋮ → Customise Home → Rotating alerts (the signed-in person's own). */
async function setRotation(page: Page, kinds: string[], within: "any" | "7" | "14" | "30") {
  await page.goto("/");
  await page.getByTestId("customize-home").click();
  await expect(page.getByTestId("home-rotation")).toBeVisible();
  // Each change saves on its own; count the saves so the reload waits for the last one.
  let saved = 0;
  const onResponse = (response: { request(): { method(): string }; url(): string }) => {
    if (response.request().method() === "POST" && new URL(response.url()).pathname === "/") saved += 1;
  };
  page.on("response", onResponse);
  let changes = 0;
  for (const kind of KINDS) {
    const row = page.getByTestId(`rotate-${kind}`);
    if ((await row.getAttribute("aria-checked")) !== String(kinds.includes(kind))) {
      await row.click();
      changes += 1;
      await expect(row).toHaveAttribute("aria-checked", String(kinds.includes(kind)));
    }
  }
  const window = page.getByTestId(`rotate-within-${within}`);
  if (!(await window.isChecked())) {
    await window.check();
    changes += 1;
  }
  await expect.poll(() => saved, { timeout: 30_000 }).toBeGreaterThanOrEqual(changes);
  page.off("response", onResponse);
  await page.reload();
  await page.getByTestId("customize-home").click();
  for (const kind of KINDS) {
    await expect(page.getByTestId(`rotate-${kind}`)).toHaveAttribute("aria-checked", String(kinds.includes(kind)));
  }
  await expect(page.getByTestId(`rotate-within-${within}`)).toBeChecked();
  await page.keyboard.press("Escape");
}

test("Customise Home decides which alerts take turns", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page);
  try {
    // Probations off: the one in focus stays, and the others wait in Up next.
    await setRotation(page, ["contracts", "leave", "lifecycle", "changes", "approvals", "payroll", "assets"], "any");
    await page.goto("/");
    await expect(card(page)).toBeVisible();
    if (!/probation/.test(await title(page).innerText())) {
      await card(page).locator(".nx-focus-next", { hasText: "probation" }).first().click();
    }
    await page.mouse.move(2, 2);
    const still = await title(page).innerText();
    await expect(position(page)).toHaveCount(0);
    await expect(card(page).locator(".nx-focus-next", { hasText: "probation" }).first()).toBeVisible();
    await page.waitForTimeout(TURN + 1_500);
    await expect(title(page)).toHaveText(still);

    // Probations only, within 7 days: they take turns, and each is that close or overdue.
    await setRotation(page, ["probation"], "7");
    await openProbations(page);
    const days = await card(page).locator(".nx-focus-item .nx-focus-due").allTextContents();
    expect(days.length).toBeGreaterThanOrEqual(3);
    for (const label of days) {
      expect(label).toMatch(/^Probation · ([1-7] days? left|Today|Overdue · \d+ days? late)$/);
    }
    const first = await title(page).innerText();
    await expect(title(page)).not.toHaveText(first, { timeout: TURN + 5_000 });
  } finally {
    await setRotation(page, KINDS, "any");
  }
});
