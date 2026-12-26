import { expect, test, type Page } from "playwright/test";

/**
 * The graphs on Home's number cards on STAGING (nothing is saved):
 *  - each card draws its own graph, in the first paint, with words for a screen reader
 *  - pointing at one, or the arrow keys, puts that month, day or person on the
 *    card; the card keeps its size, and leaving puts the figure back
 *  - the card is still one link; motion stops when reduced
 *  - nothing sticks out of a card on a computer, tablet or phone, light or dark
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
test.setTimeout(120_000);

const tiles = (page: Page) => page.locator(".nx-spot-tile");
const tile = (page: Page, title: string) => tiles(page).filter({ has: page.getByText(title, { exact: true }) });
const value = (page: Page, title: string) => tile(page, title).locator(".nx-spot-tile-value");
const note = (page: Page, title: string) => tile(page, title).locator(".nx-spot-tile-note");

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  await page.goto("/");
  await expect(tiles(page).first()).toBeVisible();
});

/** Anything drawn outside its card, as "card: part". */
const spills = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".nx-spot-tile")].flatMap((card) => {
      const box = card.getBoundingClientRect();
      return [...card.querySelectorAll(".nx-graph *")]
        .filter((part) => getComputedStyle(part).display !== "none")
        .filter((part) => {
          const own = part.getBoundingClientRect();
          return own.width > 0 && (own.left < box.left || own.right > box.right || own.top < box.top || own.bottom > box.bottom);
        })
        .map((part) => `${card.querySelector(".nx-spot-tile-label")?.textContent}: ${part.getAttribute("class")}`);
    }),
  );

test("each card has its own graph, and pointing at it answers on the card", async ({ page }) => {
  await expect(tile(page, "Active people").locator('.nx-graph[data-kind="steps"]')).toBeVisible();
  await expect(tile(page, "Latest pay run").locator('.nx-graph[data-kind="columns"]')).toBeVisible();
  await expect(tile(page, "Probation ending").locator('.nx-graph[data-kind="timeline"]')).toBeVisible();

  for (const card of await tiles(page).all()) {
    const title = await card.locator(".nx-spot-tile-label").innerText();
    const graph = card.locator(".nx-graph");
    if ((await graph.count()) === 0) continue;
    expect(await graph.getAttribute("aria-label"), title).toMatch(/: .+/);
    const before = { value: await value(page, title).innerText(), note: await note(page, title).innerText() };
    // Past the lift on hover, so only a change of size counts.
    await graph.hover();
    await page.waitForTimeout(400);
    const spots = await card.locator("[data-spot]").all();
    expect(spots.length, title).toBeGreaterThan(0);
    const size = (await card.boundingBox())!.height;
    for (const spot of spots.slice(0, 7)) {
      const box = (await spot.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await expect(card, title).toHaveAttribute("data-picked", "");
      expect((await note(page, title).innerText()).trim(), title).toMatch(/\S.*\.$/);
      expect(Math.abs((await card.boundingBox())!.height - size), `${title} keeps its size`).toBeLessThan(1);
    }
    await page.mouse.move(5, 5);
    await expect(value(page, title)).toHaveText(before.value);
    await expect(note(page, title)).toHaveText(before.note);
  }

  // The latest period is the last column, so the card and its graph agree.
  const pay = tile(page, "Latest pay run");
  const last = (await pay.locator("[data-spot]").last().boundingBox())!;
  await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2);
  await expect(note(page, "Latest pay run")).toContainText(/Gross TT\$/);
  const probation = (await tile(page, "Probation ending").locator("[data-spot]").first().boundingBox())!;
  await page.mouse.move(probation.x + probation.width / 2, probation.y + probation.height / 2);
  await expect(value(page, "Probation ending")).toHaveText(/days? (late|left)|Today/);
  await page.waitForTimeout(400);
  if (SHOTS) await page.locator(".nx-spot-tiles").screenshot({ path: `${SHOTS}/home-graphs-pointing.png` });
});

test("the arrow keys walk the graph, and the card is still a link", async ({ page }) => {
  const people = tile(page, "Active people");
  const figure = await value(page, "Active people").innerText();
  await people.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(note(page, "Active people")).toContainText("On staff today");
  await page.keyboard.press("ArrowLeft");
  await expect(note(page, "Active people")).toContainText("At the end of");
  await page.keyboard.press("Escape");
  await expect(value(page, "Active people")).toHaveText(figure);
  await people.locator(".nx-graph").click();
  await expect(page).toHaveURL(/\/people(\?|$)/);
});

test("the graphs fit every width in light and dark, and keep still when asked", async ({ page }) => {
  for (const dark of [false, true]) {
    await page.emulateMedia({ colorScheme: dark ? "dark" : "light" });
    await page.evaluate((on) => document.documentElement.classList.toggle("dark", on), dark);
    for (const width of [1920, 1440, 1100, 820, 390, 340]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForTimeout(1_200);
      const drawn = await spills(page);
      // The soft ring round a late dot may cross a card's inside edge, never its outside.
      expect(drawn, `${width}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      if (SHOTS && (width === 1440 || width === 390)) {
        await page.screenshot({ path: `${SHOTS}/home-graphs-${width}-${dark ? "dark" : "light"}.png`, fullPage: true, animations: "disabled" });
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => document.documentElement.setAttribute("data-reduce-motion", ""));
  expect(
    await page.evaluate(
      () =>
        document.getAnimations().filter((motion) => {
          const target = (motion.effect as KeyframeEffect | null)?.target;
          return target instanceof Element && target.closest(".nx-graph") !== null;
        }).length,
    ),
  ).toBe(0);
});
