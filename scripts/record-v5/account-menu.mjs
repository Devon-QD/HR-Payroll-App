// Round 5: sidebar account card (closed) and menu (open) at 1440 and 2560.
//   node scripts/record-v5/account-menu.mjs <label> <baseUrl> <outDir>
// Throwaway dev server + fictional administrator only.
import { chromium } from "playwright";

const [label, baseUrl, outDir] = process.argv.slice(2);
const PASSWORD = process.env.SHOTS_PASSWORD ?? "Shots-Only-2026!";
const browser = await chromium.launch();
const report = [];
for (const [width, height] of [[1440, 900], [2560, 1440]]) {
  const context = await browser.newContext({ baseURL: baseUrl, viewport: { width, height }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[type="email"]').first().fill("admin@q-nxus.local");
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 180_000 });
  await page.goto("/people", { waitUntil: "load", timeout: 240_000 });
  await page.waitForSelector('[data-testid="profile-badge"]');
  await page.waitForTimeout(2000);
  for (const theme of ["trust", "terracotta"]) {
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    const clip = { x: 0, y: Math.round(height * 0.35), width: Math.round(width * 0.3), height: Math.round(height * 0.65) };
    await page.screenshot({ path: `${outDir}/08-account-${width}-${theme}-closed-${label}.png`, clip });
    await page.click('[data-testid="profile-badge"]');
    await page.waitForTimeout(600);
    const menu = await page.evaluate(() => {
      const el = document.querySelector('[data-slot="dropdown-menu-content"]');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const items = [...el.querySelectorAll('[role="menuitem"]')].map((i) => ({
        text: i.textContent?.trim(),
        h: Math.round(i.getBoundingClientRect().height),
      }));
      return { width: Math.round(r.width), radius: getComputedStyle(el).borderRadius, role: el.getAttribute("role"), items };
    });
    await page.screenshot({ path: `${outDir}/08-account-${width}-${theme}-open-${label}.png`, clip });
    report.push({ width, theme, menu });
    // Keyboard: arrow down moves focus within the menu; Escape closes it.
    await page.keyboard.press("ArrowDown");
    const focused = await page.evaluate(() => document.activeElement?.getAttribute("role"));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    const closed = await page.evaluate(() => !document.querySelector('[data-slot="dropdown-menu-content"][data-open]'));
    report.push({ width, theme, keyboardFocus: focused, closedOnEscape: closed });
  }
  if (width === 1440) {
    // Ctrl+, opens Settings.
    await page.keyboard.press("Control+Comma");
    await page.waitForURL((u) => u.pathname.startsWith("/settings"), { timeout: 60_000 }).catch(() => {});
    report.push({ shortcut: new URL(page.url()).pathname });
    await page.goto("/whats-new", { waitUntil: "load", timeout: 240_000 });
    report.push({ whatsNew: await page.locator('[data-testid="whats-new-notes"]').count() });
    await page.screenshot({ path: `${outDir}/09-whats-new-1440-${label}.png`, fullPage: false });
  }
  await context.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
