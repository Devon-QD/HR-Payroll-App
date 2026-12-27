import { expect, test, type Page } from "playwright/test";

/**
 * One set of leave colours on STAGING (nothing is saved):
 *  - vacation is the same colour on Home, Who's Out and the leave register, light and dark
 *  - on Home red is only for late: soon is amber, later is grey, whatever the theme
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const SHOTS = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, contextOptions: { reducedMotion: "reduce" } });
test.setTimeout(180_000);

test.beforeEach(async ({ page }) => {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
});

const setDark = (page: Page, dark: boolean) =>
  page.evaluate((on) => document.documentElement.classList.toggle("dark", on), dark);

/** The app puts the saved light or dark choice back once it has loaded, so set it again for each try. */
const inMode = (page: Page, dark: boolean, check: () => Promise<void>) =>
  expect(async () => {
    await setDark(page, dark);
    await check();
    expect(await page.evaluate(() => document.documentElement.classList.contains("dark")), "still in this mode").toBe(dark);
  }).toPass({ timeout: 15_000 });

/** A token as the browser paints it. */
const painted = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.background = `var(${name})`;
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  }, token);

const background = (locator: ReturnType<Page["locator"]>) =>
  locator.evaluate((element) => getComputedStyle(element).backgroundColor);

test("vacation has one colour on Home, Who's Out and the leave register", async ({ page }) => {
  let light = "";
  for (const dark of [false, true]) {
    const name = dark ? "dark" : "light";
    await page.goto("/");
    let vacation = "";
    const mark = page.getByTestId("dashboard-coming-up").locator("li", { hasText: "Vacation Leave" }).locator(".nx-leave-mark").first();
    const today = page.locator('.nx-graph[data-kind="week"] .nx-graph-column[data-when="today"] .nx-graph-person');
    await expect(today.first()).toBeAttached();
    await inMode(page, dark, async () => {
      vacation = await painted(page, "--leave-vacation");
      expect(vacation).toMatch(/^rgb/);
      // Coming up lists only the nearest few dates, so vacation may not be among them.
      if (await mark.count()) expect(await background(mark), `Coming up ${name}`).toBe(vacation);
      expect(await today.evaluateAll((dots) => dots.map((dot) => getComputedStyle(dot).backgroundColor)), `graph ${name}`).toContain(vacation);
    });
    // Light and dark are two different colours, so a page in the wrong mode can't pass.
    if (dark) expect(vacation).not.toBe(light);
    else light = vacation;
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/leave-colours-home-${name}.png`, fullPage: true, animations: "disabled" });

    await page.goto("/people/leave/calendar");
    // The key under the calendar: a dot, then the leave type's name.
    const key = page.getByTestId("whos-out-live").locator("span.inline-flex", { hasText: /^Vacation Leave$/ }).filter({ visible: true }).last();
    await expect(key).toBeVisible();
    await inMode(page, dark, async () => {
      const keyColours = await key.evaluate((element) =>
        [element, ...element.querySelectorAll("*"), ...(element.parentElement?.children ?? [])].map((part) => getComputedStyle(part).backgroundColor),
      );
      expect(keyColours, `Who's Out ${name}`).toContain(vacation);
    });
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/leave-colours-whos-out-${name}.png`, fullPage: true, animations: "disabled" });

    await page.goto("/reports/people/leave-register");
    const chip = page.getByTestId("leave-register-filters").locator("label", { hasText: "Vacation Leave" }).locator("span").first();
    await expect(chip).toBeVisible();
    await inMode(page, dark, async () => expect(await background(chip), `register ${name}`).toBe(vacation));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/leave-colours-register-${name}.png`, fullPage: true, animations: "disabled" });
  }
});

test("the printed leave register uses the same colours", async ({ page }) => {
  await page.goto("/reports/people/leave-register/print");
  const sheet = page.getByTestId("leave-register-print");
  await expect(sheet).toBeVisible();
  const vacation = await painted(page, "--leave-vacation");
  const used = await sheet
    .locator("*")
    .evaluateAll((parts) => parts.flatMap((part) => [getComputedStyle(part).backgroundColor, getComputedStyle(part).fill]));
  expect(used).toContain(vacation);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/leave-colours-print.png`, fullPage: true });
});

test("on Home red is only for late, in every theme", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".nx-graph-dot").first()).toBeAttached();
  const themes = ["iris", "cobalt", "navy", "teal", "harbour", "pine", "plum", "rosewood", "terracotta", "graphite"];
  for (const theme of themes) {
    await page.evaluate((id) => document.documentElement.setAttribute("data-theme", id), theme);
    const [red, amber] = [await painted(page, "--destructive"), await painted(page, "--due-soon")];
    const dots = await page
      .locator(".nx-graph-dot")
      .evaluateAll((all) => all.map((dot) => [dot.getAttribute("data-state"), getComputedStyle(dot).backgroundColor] as const));
    for (const [state, colour] of dots) {
      if (state === "late") expect(colour, theme).toBe(red);
      else if (state === "soon") expect(colour, theme).toBe(amber);
      else expect([red, amber], theme).not.toContain(colour);
    }
  }
  const pills = await page.locator(".nx-focus-due").evaluateAll((all) => all.map((pill) => [pill.textContent ?? "", pill.getAttribute("data-tone")] as const));
  for (const [text, tone] of pills) {
    if (!/late|overdue/i.test(text)) expect(tone, text).not.toMatch(/danger|overdue/);
  }
});
