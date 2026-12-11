/**
 * Inline @page for payslip print / PDF. A4 (210 × 297 mm) with 12 mm margins
 * so the slip and the credit below it sit in the area typical printers can
 * actually mark. `!important` wins over the app-wide `@page { size: auto }`
 * in globals.css, which is for other reports.
 *
 * Named CSS pages (`@page name` + `page: name`) make Chromium emit a
 * trailing blank sheet. A plain @page override on the print document does
 * not.
 *
 * Playwright PDF uses the same size (`PAYSLIP_PDF_OPTIONS`). One payslip per
 * page. Content width is 100% of this content box (186 × 273 mm).
 */
export const PAYSLIP_PAGE_STYLE = `
@page {
  size: A4 !important;
  margin: 12mm !important;
}
`;

/** A4 content box at 12 mm margins: 210 − 24 by 297 − 24. */
export const PAYSLIP_PRINT_WIDTH_MM = 186;
export const PAYSLIP_PRINT_HEIGHT_MM = 273;

/**
 * PDF page size for the same print document. `preferCSSPageSize` keeps the
 * CSS @page in charge (including the 12 mm margin). `format` is A4 so the
 * engine default cannot fall back to Letter when CSS page size is ignored.
 * Playwright margins stay 0 so they do not stack on the CSS margin.
 */
export const PAYSLIP_PDF_OPTIONS = {
  format: "A4" as const,
  printBackground: true,
  preferCSSPageSize: true,
  margin: { top: "0", right: "0", bottom: "0", left: "0" },
};
