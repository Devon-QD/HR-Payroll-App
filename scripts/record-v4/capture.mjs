// Round 4 before/after screenshots against a throwaway dev server.
//   node scripts/record-v4/capture.mjs <label> <baseUrl> <outDir> <ids.json>
// ids.json: { riley, contract, asset, payRun, leave } from the fixture DB.
// Signs in as the fictional HR admin (admin@q-nxus.local) and employee
// (riley.chen@example.com); themes are switched with data-theme only.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const [label, baseUrl, outDir, idsPath] = process.argv.slice(2);
const ids = JSON.parse(readFileSync(idsPath, "utf8"));
const PASSWORD = process.env.SHOTS_PASSWORD ?? "Shots-Only-2026!";
const THEMES = ["trust", "emerald"];
const VIEWPORTS = {
  desktop: { width: 1440, height: 1300 },
  phone: { width: 390, height: 844 },
};

const pages = [
  { key: "01-my-profile", path: "/me", as: "riley.chen@example.com" },
  { key: "02-employee-record", path: `/people/employees/${ids.riley}`, as: "admin@q-nxus.local" },
  {
    key: "03-contract",
    path: `/people/employees/${ids.riley}/contracts/${ids.contract}`,
    as: "admin@q-nxus.local",
  },
  { key: "04-asset", path: `/assets/${ids.asset}`, as: "admin@q-nxus.local" },
  { key: "05-pay-run", path: `/payroll/runs/${ids.payRun}`, as: "admin@q-nxus.local" },
  { key: "06-leave-request", path: `/people/leave/${ids.leave}`, as: "admin@q-nxus.local" },
];

const browser = await chromium.launch();
const contexts = new Map();
async function contextFor(email, viewport) {
  const key = `${email}|${viewport.width}`;
  if (contexts.has(key)) return contexts.get(key);
  const context = await browser.newContext({
    baseURL: baseUrl,
    viewport,
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    timezoneId: "America/Port_of_Spain",
  });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 120_000 });
  await page.close();
  contexts.set(key, context);
  return context;
}

const report = [];
for (const [vpName, viewport] of Object.entries(VIEWPORTS)) {
  for (const item of pages) {
    const context = await contextFor(item.as, viewport);
    const page = await context.newPage();
    await page.goto(item.path, { waitUntil: "networkidle", timeout: 180_000 });
    // Let client widgets (local time, menus) hydrate before the shot.
    await page.waitForFunction(() => !document.body.innerText.includes("— local time"), null, { timeout: 5_000 }).catch(() => {});
    await page.waitForTimeout(2500);
    for (const theme of THEMES) {
      await page.evaluate((t) => {
        document.documentElement.setAttribute("data-theme", t);
      }, theme);
      await page.waitForTimeout(250);
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      const file = `${outDir}/${item.key}-${vpName}-${theme}-${label}.png`;
      await page.screenshot({ path: file, fullPage: true });
      report.push({ file, url: page.url(), scrollWidth, viewport: viewport.width });
    }
    await page.close();
  }
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
