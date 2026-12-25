import { expect, test, type Page } from "playwright/test";

/**
 * Clearing the day from Home on STAGING (declines one stock request that
 * run-e2e.sh makes for it; nothing else is saved):
 *  - the panel goes from one decision to the next, and a number key only chooses
 *  - Later in the panel puts one off and moves on
 *  - the numbers say what they mean, and quiet ones share the All clear line
 *  - on a phone the other cards fold; nothing overflows, in light or dark
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
test.setTimeout(120_000);

const card = (page: Page) => page.getByTestId("needs-you-focus");
const panel = (page: Page) => page.getByTestId("home-decision-panel");
const drawer = (page: Page) => page.locator('[data-slot="drawer-content"]');

async function shot(page: Page, name: string, fullPage = true) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-clear-day-${name}.png`, fullPage });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  await page.goto("/");
  await expect(card(page)).toBeVisible();
});

/** Puts items off until `itemId` is in front, then brings the rest back. */
async function focusOn(page: Page, itemId: string, upNext: RegExp) {
  const open = card(page).locator(`[data-item-id="${itemId}"]`);
  for (let turn = 0; turn < 40 && !(await open.isVisible()); turn += 1) {
    await card(page).getByRole("button", { name: "Later" }).click();
  }
  await expect(open).toBeVisible();
  const back = page.getByTestId("needs-you-later").getByRole("button", { name: "Bring back" });
  if (await back.count()) await back.click();
  // The most urgent is in front again: pick this one from Up next.
  if (!(await open.isVisible())) await card(page).locator(".nx-focus-next", { hasText: upNext }).click();
  await expect(open).toBeVisible();
  return open;
}

test("a number key only chooses, and Later moves to the next decision", async ({ page }) => {
  const ids = (await card(page).getAttribute("data-item-ids"))!.split(" ");
  const probation = ids.find((id) => /^probation-(?!leaver-)/.test(id));
  expect(probation, "run-e2e.sh sets up probations ending soon").toBeTruthy();
  const saves: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && /probation|outcome/.test(request.postData() ?? "")) saves.push(request.url());
  });
  await (await focusOn(page, probation!, /probation/)).click();
  await expect(drawer(page)).toContainText(/Decision 1 of \d+/);
  const form = panel(page).getByTestId("probation-decision-form");
  await expect(form).toBeVisible({ timeout: 30_000 });

  saves.length = 0;
  await drawer(page).press("2");
  await expect(form.getByRole("radio", { name: /Extend probation/ })).toBeChecked();
  await page.keyboard.press("1");
  await expect(form.getByRole("radio", { name: /Confirm appointment/ })).toBeChecked();
  // Typed in a box, a number is a number.
  await form.getByLabel(/Comment/).fill("");
  await form.getByLabel(/Comment/).press("3");
  await expect(form.getByRole("radio", { name: /Confirm appointment/ })).toBeChecked();
  await page.waitForTimeout(500);
  expect(saves, "choosing saves nothing").toEqual([]);
  await shot(page, "deciding", false);

  const first = await page.getByTestId("home-decision-reason").innerText();
  await drawer(page).getByRole("button", { name: "Later" }).click();
  await expect(drawer(page)).toContainText(/Decision 2 of \d+/);
  await expect(page.getByTestId("home-decision-saved")).toContainText("put off until tomorrow");
  await expect(page.getByTestId("home-decision-reason")).not.toHaveText(first);
  await page.waitForTimeout(1_500);
  await shot(page, "next", false);

  // To the end, saving nothing.
  for (let turn = 0; turn < 30 && !(await page.getByTestId("home-decision-finished").isVisible()); turn += 1) {
    await drawer(page).getByRole("button", { name: "Later" }).click();
  }
  await expect(page.getByTestId("home-decision-finished")).toContainText(/\d+ put off until tomorrow/);
  await shot(page, "finished", false);
  await page.getByRole("button", { name: "Back to Home" }).click();
  await expect(panel(page)).toHaveCount(0);
  await page.getByTestId("needs-you-later").getByRole("button", { name: "Bring back" }).click();
  await expect(card(page)).toHaveAttribute("data-item-ids", ids.join(" "));
});

test("a stock request is declined from Home, and the next decision opens", async ({ page }) => {
  await (await focusOn(page, "stockreq-e2e-home-stock", /stock request/)).click();
  const form = panel(page).getByTestId("home-stock-decision");
  await expect(form).toBeVisible({ timeout: 30_000 });
  await expect(panel(page).getByTestId("home-stock-lines")).toContainText("free now");
  await expect(panel(page)).toContainText("Staging test: Home");
  // Declining needs a reason, so the number goes to the reason first.
  await expect(form.getByRole("button", { name: "Decline", exact: true })).toBeDisabled();
  await drawer(page).press("2");
  await expect(form.getByLabel("Note")).toBeFocused();
  await form.getByLabel("Note").fill("Staging test");
  await shot(page, "stock", false);
  await form.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(page.getByTestId("home-decision-saved")).toContainText("stock request declined", { timeout: 30_000 });
  await expect(drawer(page)).toContainText(/Decision 2 of \d+/);
  await page.keyboard.press("Escape");
  await expect(card(page)).not.toHaveAttribute("data-item-ids", /stockreq-e2e-home-stock/, { timeout: 30_000 });
});

/** Text on the band against the band, as drawn. */
async function bandContrast(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const paint = (colours: string[]) => {
      canvas.clearRect(0, 0, 1, 1);
      for (const colour of colours) {
        canvas.fillStyle = colour;
        canvas.fillRect(0, 0, 1, 1);
      }
      return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const light = (rgb: number[]) =>
      rgb
        .map((v) => v / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    const back = getComputedStyle(document.querySelector(".nx-spot-band")!).backgroundColor;
    const text = getComputedStyle(document.querySelector(".nx-spot-intro p")!).color;
    const [a, b] = [light(paint([back])), light(paint([back, text]))];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}

test("the numbers explain themselves, and Home reads well on a phone and in dark", async ({ page }) => {
  // Work waiting: decisions first, numbers under them.
  await expect(page.locator('[data-layout="work-first"]')).toHaveCount(1);
  const top = async (selector: string) => (await page.locator(selector).first().boundingBox())!.y;
  expect(await top('[data-testid="needs-you-focus"]')).toBeLessThan(await top(".nx-spot-tiles"));
  for (const note of await page.locator(".nx-spot-tile-note").allInnerTexts()) expect(note.trim()).toMatch(/\S.*\.$/);
  for (const words of await page.locator(".nx-spot-tile-bars").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")))) {
    expect(words).toMatch(/: .+ \d/);
  }
  await expect(page.locator('.nx-spot-tile[href="/people"]')).toContainText("Active people");
  for (const link of await page.locator('[data-testid="home-clear-links"] a').all()) {
    expect(await link.getAttribute("href")).toMatch(/^\//);
  }

  for (const dark of [false, true]) {
    await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
    await page.evaluate((on) => document.documentElement.classList.toggle("dark", on), dark);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.waitForTimeout(500);
    expect(await bandContrast(page), dark ? "dark" : "light").toBeGreaterThanOrEqual(4.5);
    await shot(page, dark ? "dark" : "light");
    for (const width of [1100, 820, 390]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
    await page.waitForTimeout(300);
    await shot(page, dark ? "phone-dark" : "phone");
  }

  // Phone: a folded card opens and closes with a tap.
  const quick = page.locator('[data-home-card="quick-actions"]');
  await expect(quick.locator(".nx-home-actions")).toBeHidden();
  await quick.getByRole("button", { name: /Quick actions/ }).click();
  await expect(quick.locator(".nx-home-actions")).toBeVisible();
  await quick.getByRole("button", { name: /Quick actions/ }).click();
  await expect(quick.locator(".nx-home-actions")).toBeHidden();
});
