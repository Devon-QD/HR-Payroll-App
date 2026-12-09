import "server-only";

import type { CellValue } from "exceljs";

import { MAX_IMPORT_ROWS } from "@/src/modules/registry/lib/import-register";

export const MAX_SPREADSHEET_BYTES = 5 * 1024 * 1024;

function cellText(value: CellValue): string {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) return value.richText.map((part) => part.text).join("");
    if ("result" in value) return cellText((value as { result?: CellValue }).result ?? null);
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("error" in value) return "";
    return "";
  }
  return String(value);
}

function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/**
 * The first worksheet of an .xlsx file as CSV text, for the register import
 * (dates as YYYY-MM-DD, formulas as their last result, blank rows dropped).
 */
export async function spreadsheetToCsv(data: ArrayBuffer): Promise<{ csv: string; sheet: string }> {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(data);
  const sheet = workbook.worksheets.find((candidate) => candidate.state === "visible") ?? workbook.worksheets[0];
  if (!sheet) throw new Error("The file has no worksheet.");
  const lines: string[] = [];
  let width = 0;
  sheet.eachRow({ includeEmpty: false }, (row) => {
    if (lines.length > MAX_IMPORT_ROWS + 1) return;
    const cells: string[] = [];
    for (let column = 1; column <= row.cellCount; column += 1) cells.push(cellText(row.getCell(column).value).trim());
    while (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
    if (cells.length === 0) return;
    if (lines.length === 0) width = cells.length;
    while (cells.length < width) cells.push("");
    lines.push(cells.map(csvField).join(","));
  });
  return { csv: lines.join("\n"), sheet: sheet.name };
}
