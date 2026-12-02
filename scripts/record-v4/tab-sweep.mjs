// Width sweep: the record band tab row must be one line and the page must
// not scroll sideways, 390–1920px.
//   node scripts/record-v4/tab-sweep.mjs <baseUrl> <email> <password> <path>...
import { chromium } from "playwright";

const [baseUrl, email, password, ...paths] = process.argv.slice(2);
const browser = await chromium.launch();
const context = await browser.newContext({ baseURL: baseUrl, ignoreHTTPSErrors: true });
const page = await context.newPage();
await page.goto("/login");
await page.locator('input[type="email"], input[name="email"]').first().fill(email);
await page.locator('input[type="password"]').first().fill(password);
await page.locator('button[type="submit"]').first().click();
await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });

const problems = [];
let checks = 0;
for (const path of paths) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(path, { waitUntil: "load" });
  await page.locator("nav.nx-record-tabs").first().waitFor({ timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  for (let width = 390; width <= 1920; width += 10) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(60);
    const result = await page.evaluate(() => {
      const nav = document.querySelector("nav.nx-record-tabs");
      if (!nav) return { missing: true };
      const tabs = Array.from(nav.children).filter(
        (el) => el.classList.contains("nx-record-tab"),
      );
      const tops = new Set(tabs.map((el) => Math.round(el.getBoundingClientRect().top)));
      const navBox = nav.getBoundingClientRect();
      const lastRight = Math.max(...tabs.map((el) => el.getBoundingClientRect().right));
      const active = nav.querySelector('[aria-current="page"], [aria-current="true"]');
      return {
        rows: tops.size,
        clipped: lastRight > navBox.right + 1,
        activeVisible: Boolean(active),
        pageScroll: document.documentElement.scrollWidth > window.innerWidth,
        count: tabs.length,
      };
    });
    checks += 1;
    if (result.missing || result.rows !== 1 || result.clipped || !result.activeVisible || result.pageScroll) {
      problems.push({ path, width, ...result });
    }
  }
}
await browser.close();
console.log(JSON.stringify({ checks, problems: problems.slice(0, 20), problemCount: problems.length }));
