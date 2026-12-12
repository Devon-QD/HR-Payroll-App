import { mkdirSync, writeFileSync } from "node:fs";

import ExcelJS from "exceljs";
import { expect, test } from "playwright/test";

/**
 * Payroll register Excel on STAGING: every pay run downloads as a real
 * workbook whose rows add up and whose totals match, and each download is
 * recorded. Reads pay runs only; changes nothing.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const OUT = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000, navigationTimeout: 30_000 });

const cents = (value: unknown) => Math.round(Number(value) * 100);

test("every pay run's register adds up", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));

  await page.goto("/payroll/runs");
  const hrefs = await page.locator('a[href^="/payroll/runs/c"]').evaluateAll((links) =>
    links.map((link) => link.getAttribute("href")!.split(/[?#]/)[0]!.split("/").slice(0, 4).join("/")));
  const runs = [...new Set(hrefs)];
  expect(runs.length).toBeGreaterThan(0);

  for (const run of runs) {
    const response = await page.request.get(`${run}/paysheet/export?format=xlsx`, { timeout: 60_000 });
    expect(response.status(), run).toBe(200);
    expect(response.headers()["content-type"]).toContain("spreadsheetml");
    const bytes = await response.body();
    const name = /filename="([^"]+)"/.exec(response.headers()["content-disposition"] ?? "")?.[1] ?? "register.xlsx";
    if (OUT) {
      mkdirSync(`${OUT}/registers`, { recursive: true });
      writeFileSync(`${OUT}/registers/${name}`, bytes);
    }

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    const sheet = workbook.getWorksheet("Paysheet")!;
    let header = 0;
    let total = 0;
    sheet.eachRow((row, number) => {
      if (row.getCell(1).value === "Emp. no.") header = number;
      if (header && row.getCell(2).value === "TOTAL") total = number;
    });
    expect(header, name).toBeGreaterThan(0);
    expect(total, name).toBeGreaterThan(header + 1);

    const sums = Array.from({ length: 9 }, () => 0);
    for (let number = header + 1; number < total; number += 1) {
      const amounts = Array.from({ length: 9 }, (_, i) => sheet.getRow(number).getCell(5 + i).value);
      amounts.forEach((value, i) => {
        expect(typeof value, `${name} row ${number}`).toBe("number");
        sums[i]! += cents(value);
      });
      const [, , gross, paye, nis, health, other, deductions, net] = amounts.map(cents) as number[];
      expect(paye! + nis! + health! + other!, `${name} row ${number} deductions`).toBe(deductions);
      expect(gross! - deductions!, `${name} row ${number} net`).toBe(net);
    }
    sums.forEach((sum, i) => {
      const cell = sheet.getRow(total).getCell(5 + i);
      expect(cell.formula, name).toContain("SUM(");
      expect(cents(cell.result), `${name} total ${i}`).toBe(sum);
    });
  }
});
