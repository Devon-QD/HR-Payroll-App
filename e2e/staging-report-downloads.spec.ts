import { mkdirSync, writeFileSync } from "node:fs";

import ExcelJS from "exceljs";
import { expect, test, type Page } from "playwright/test";

/**
 * Report downloads on STAGING: every report has a Download Excel button, and
 * its workbook carries the logo, who generated it, and the same rows as the
 * CSV. Reads reports only; changes nothing but the audit trail.
 */
const ADMIN = process.env.E2E_ADMIN_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";
const OUT = process.env.E2E_BASELINE_DIR ?? "";

test.skip(!/:3443\b/.test(process.env.PLAYWRIGHT_BASE_URL ?? "") || !ADMIN || !PASSWORD, "staging only");
test.use({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 }, actionTimeout: 15_000, navigationTimeout: 30_000 });

/** Page, and its download when the address is not simply page + /export. */
const REPORTS: Array<{ page: string; file?: string; csv?: false }> = [
  { page: "/reports/payroll/monthly?preset=this_year&scope=all&generated=1" },
  { page: "/reports/payroll/monthly?scope=all&generated=1" },
  { page: "/reports/payroll/td4?year=2026", csv: false },
  { page: "/reports/payroll/nis-return" },
  { page: "/reports/payroll/journal", csv: false },
  { page: "/reports/payroll/remittance-kit" },
  { page: "/reports/payroll/remittance" },
  { page: "/reports/payroll/year-end" },
  { page: "/reports/payroll/readiness" },
  { page: "/reports/payroll/nis-detail" },
  { page: "/reports/payroll/prior-employment-exceptions" },
  { page: "/reports/payroll/payment-exceptions" },
  { page: "/reports/payroll/payslip-delivery" },
  { page: "/reports/payroll/pay-run-approval-log" },
  { page: "/reports/people/headcount" },
  { page: "/reports/people/starters-leavers" },
  { page: "/reports/people/contract-type-mix" },
  { page: "/reports/people/leave-balances" },
  { page: "/reports/people/leave-register" },
  { page: "/reports/people/contract-expiry" },
  { page: "/reports/people/missing-documents" },
  { page: "/reports/people/policies" },
  { page: "/reports/people/lifecycle" },
  { page: "/reports/assets/register" },
  { page: "/reports/assets/unassigned" },
  { page: "/reports/assets/warranty" },
  { page: "/reports/assets/outstanding-returns" },
  { page: "/reports/assets/spending?period=all" },
  { page: "/reports/assets/consumption?period=all&by=item" },
  { page: "/reports/assets/consumption?period=all&by=recipient" },
  { page: "/reports/insights" },
  { page: "/reports/overview" },
  { page: "/administration/audit" },
];

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator('input[type="email"], input[name="email"]').first().fill(ADMIN);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

/** RFC 4180 rows. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^﻿/, "");
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i]!;
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { rows.at(-1)!.push(cell); cell = ""; }
    else if (char === "\n") { rows.at(-1)!.push(cell); cell = ""; rows.push([]); }
    else if (char !== "\r") cell += char;
  }
  if (cell || rows.at(-1)!.length) rows.at(-1)!.push(cell);
  return rows.filter((row) => row.length > 0 && row.some((value) => value !== ""));
}

/** The row under the grouped headings: the first one Excel can filter. */
function headerRow(sheet: ExcelJS.Worksheet): number {
  const repeated = /^(\d+):(\d+)$/.exec(sheet.pageSetup.printTitlesRow ?? "");
  expect(repeated, `${sheet.name} repeats its headings`).not.toBeNull();
  return Number(repeated![2]);
}

/** What the cell shows: the stored result when it holds a formula. */
function plainValue(cell: ExcelJS.Cell): unknown {
  const raw = cell.value as unknown;
  if (!raw || typeof raw !== "object" || !("formula" in raw)) return raw;
  // ExcelJS leaves the result out when reading a stored zero.
  return (raw as { result?: unknown }).result ?? 0;
}

/** The figure in the last row of a column, found by its heading. */
function lastFigure(sheet: ExcelJS.Worksheet, heading: string): number {
  const headings = sheet.getRow(headerRow(sheet));
  let column = 0;
  headings.eachCell((cell, number) => { if (cell.value === heading) column = number; });
  expect(column, `${sheet.name} has ${heading}`).toBeGreaterThan(0);
  return Number(plainValue(sheet.getRow(sheet.rowCount).getCell(column)));
}

function sameValue(csv: string, cell: ExcelJS.Cell): boolean {
  const value = plainValue(cell);
  if (value == null || value === "") return csv === "";
  if (value instanceof Date) {
    const written = new Date(csv);
    // Moments are shown on the Trinidad clock, four hours behind UTC.
    const hours = (written.getTime() - value.getTime()) / 3_600_000;
    return Math.abs(hours) < 0.001 || Math.abs(hours - 4) < 0.001;
  }
  if (typeof value === "number") {
    const amount = Number(csv.replace(/[^0-9.-]/g, ""));
    return Math.abs(amount - value) < 0.005;
  }
  // The CSV guards text that looks like a formula with a leading quote.
  const plain = (text: string) => text.replace(/^'(?=[=+\-@])/, "").replace(/\s+/g, " ").trim();
  return plain(csv) === plain(String(value));
}

test("every report downloads as a branded workbook with the same rows as its CSV", async ({ page }) => {
  test.setTimeout(600_000);
  await signIn(page);
  const problems: string[] = [];

  for (const report of REPORTS) {
    const [path, query = ""] = report.page.split("?");
    const opened = await page.goto(report.page);
    expect(opened?.status(), report.page).toBe(200);
    const button = page.getByRole("button", { name: "Download Excel" });
    const hasButton = await button.first().waitFor({ state: "visible", timeout: 15_000 }).then(() => true, () => false);
    if (!hasButton) { problems.push(`${report.page}: no Download Excel button`); continue; }
    expect(await button.count(), `${report.page} has one button`).toBe(1);

    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 60_000 }),
      button.click(),
    ]);
    const file = await download.path();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(file);
    if (OUT) {
      mkdirSync(`${OUT}/reports`, { recursive: true });
      writeFileSync(`${OUT}/reports/${download.suggestedFilename()}`, Buffer.from(await workbook.xlsx.writeBuffer()));
    }

    for (const sheet of workbook.worksheets) {
      const where = `${report.page} [${sheet.name}]`;
      if (sheet.getImages().length !== 1) problems.push(`${where}: no logo`);
      if (!/Generated .+ by \S+/.test(sheet.headerFooter.oddFooter ?? "")) problems.push(`${where}: no generated-by`);
      const texts: string[] = [];
      // Not cell.text: ExcelJS cannot put a merged formula cell into words.
      sheet.eachRow((row) => row.eachCell((cell) => texts.push(String(plainValue(cell)))));
      if (texts.some((text) => /undefined|NaN|\[object|Invalid Date/.test(text))) problems.push(`${where}: broken value`);
    }

    // Employer NIS includes Class Z on both sheets of the kit.
    if (path === "/reports/payroll/remittance-kit") {
      const [totals, detail] = workbook.worksheets as [ExcelJS.Worksheet, ExcelJS.Worksheet];
      expect(lastFigure(detail, "Employer NIS")).toBeCloseTo(lastFigure(totals, "NIS (employer)"), 2);
      expect(lastFigure(detail, "Employee NIS")).toBeCloseTo(lastFigure(totals, "NIS (employee)"), 2);
    }

    if (report.csv === false) continue;
    const response = await page.request.get(`${path}/export${query ? `?${query}` : ""}`, { timeout: 60_000 });
    expect(response.status(), report.page).toBe(200);
    const [, ...csvRows] = parseCsv(await response.text());
    const sheet = workbook.worksheets[0]!;
    const first = headerRow(sheet) + 1;
    // The audit trail grows with each download, so its newest rows differ.
    if (path === "/administration/audit") continue;
    csvRows.forEach((csvRow, index) => {
      csvRow.forEach((value, column) => {
        const cell = sheet.getRow(first + index).getCell(column + 1);
        if (!sameValue(value, cell) && !(cell.value === "Total" && /^total$/i.test(value))) {
          problems.push(`${report.page} row ${index + 1} column ${column + 1}: CSV and Excel differ`);
        }
      });
    });
  }

  expect(problems).toEqual([]);
});

test("the Registry report and the Assets list download in the same style", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  for (const path of ["/registry/reports/export?format=xlsx", "/assets/export"]) {
    const response = await page.request.get(path, { timeout: 60_000 });
    // Registry can be switched off for an organisation.
    if (response.status() === 404 && path.startsWith("/registry")) continue;
    expect(response.status(), path).toBe(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await response.body()) as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    expect(workbook.worksheets[0]!.getImages().length, path).toBe(1);
    expect(workbook.worksheets[0]!.headerFooter.oddFooter, path).toMatch(/Generated .+ by \S+/);
  }
});

test("templates and the bank file keep their headings on row 1", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  const open = async (path: string) => {
    const response = await page.request.get(path, { timeout: 60_000 });
    expect(response.status(), path).toBe(200);
    const bytes = await response.body();
    if (OUT) {
      mkdirSync(`${OUT}/reports`, { recursive: true });
      const name = /filename="([^"]+)"/.exec(response.headers()["content-disposition"] ?? "")?.[1] ?? "file.xlsx";
      writeFileSync(`${OUT}/reports/${name}`, bytes);
    }
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    return workbook;
  };

  for (const [path, heading] of [
    ["/payroll/hours/template?month=2027-01", "Employee number"],
    ["/people/employees/import/template", "First name"],
  ] as const) {
    const workbook = await open(path);
    // Uploads read the first sheet, starting at its first row.
    expect(workbook.worksheets[0]!.getRow(1).getCell(1).value, path).toBe(heading);
    expect(workbook.getWorksheet("How to fill it in")!.getImages().length, path).toBe(1);
  }

  await page.goto("/payroll/runs");
  const run = await page.locator('a[href^="/payroll/runs/c"]').first().getAttribute("href");
  const id = run!.split(/[?#]/)[0]!.split("/")[3]!;
  const bank = await open(`/payroll/runs/${id}/bank-export-xlsx`);
  expect(bank.getWorksheet("Disbursements")!.getRow(1).getCell(1).value).toBe("schemaVersion");
  expect(bank.getWorksheet("Summary")!.getRow(2).getCell(1).value).toBe("schemaVersion");
});
