// Round 5 before/after screenshots (area colours + high-resolution layout)
// against a throwaway dev server.
//   node scripts/record-v5/capture.mjs <label> <baseUrl> <outDir> <ids.json>
// ids.json: { riley, payRun } from the throwaway fixture DB. Signs in as the
// fictional administrator (admin@q-nxus.local). Organisation themes are
// switched with data-theme only (nothing is saved).
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const [label, baseUrl, outDir, idsPath] = process.argv.slice(2);
const ids = JSON.parse(readFileSync(idsPath, "utf8"));
const PASSWORD = process.env.SHOTS_PASSWORD ?? "Shots-Only-2026!";
const EMAIL = "admin@q-nxus.local";
const THEMES = ["trust", "terracotta"];
const VIEWPORTS = {
  "1440": { width: 1440, height: 900 },
  "2560": { width: 2560, height: 1440 },
  "3840": { width: 3840, height: 2160 },
};
const PHONE = { width: 390, height: 844 };

const pages = [
  { key: "01-dashboard", path: "/" },
  { key: "02-people", path: "/people" },
  { key: "03-employee-record", path: `/people/employees/${ids.riley}` },
  { key: "04-pay-run", path: `/payroll/runs/${ids.payRun}` },
  { key: "05-asset-register", path: "/assets" },
  { key: "06-settings", path: "/settings" },
  { key: "07-appearance", path: "/administration/appearance" },
];

const browser = await chromium.launch();

async function signedInContext(viewport) {
  const context = await browser.newContext({
    baseURL: baseUrl,
    viewport,
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    timezoneId: "America/Port_of_Spain",
  });
  const page = await context.newPage();
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(EMAIL);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 180_000 });
  await page.close();
  return context;
}

async function open(context, path) {
  const page = await context.newPage();
  await page.goto(path, { waitUntil: "load", timeout: 240_000 });
  await page.waitForSelector('[data-slot="page-shell"]', { timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(2500);
  return page;
}

const report = [];
for (const [vpName, viewport] of Object.entries(VIEWPORTS)) {
  const context = await signedInContext(viewport);
  for (const item of pages) {
    const page = await open(context, item.path);
    for (const theme of THEMES) {
      await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
      await page.waitForTimeout(300);
      const metrics = await page.evaluate(() => {
        const shell = document.querySelector('[data-slot="page-shell"]');
        const scope = document.querySelector('[data-slot="area-scope"]');
        return {
          scrollWidth: document.documentElement.scrollWidth,
          rootFontSize: getComputedStyle(document.documentElement).fontSize,
          shellWidth: shell ? Math.round(shell.getBoundingClientRect().width) : null,
          area: scope?.getAttribute("data-area") ?? null,
          primary: scope ? getComputedStyle(scope).getPropertyValue("--primary").trim() : null,
        };
      });
      const file = `${outDir}/${item.key}-${vpName}-${theme}-${label}.png`;
      await page.screenshot({ path: file, fullPage: true });
      report.push({ file, viewport: viewport.width, ...metrics });
    }
    await page.close();
  }
  await context.close();
}

// Phone: no horizontal scroll at 390px on any page (no screenshots).
const phone = await signedInContext(PHONE);
for (const item of pages) {
  const page = await open(phone, item.path);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  report.push({ phone: item.path, viewport: 390, scrollWidth });
  await page.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
