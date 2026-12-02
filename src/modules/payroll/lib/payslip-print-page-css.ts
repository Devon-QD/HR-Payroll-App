/**
 * Inline @page for payslip print / PDF: A4 portrait (210 × 297 mm), 12 mm
 * margins. The payslip sheet is laid out inside 186 × 255 mm, which fits the
 * printable area of A4 and of US Letter (215.9 × 279.4 mm) at 100%, so the
 * same layout prints cleanly on either paper with no clipping and no blank
 * second page. Batch packing still budgets against the (shorter) Letter
 * height for the same reason.
 *
 * Named CSS pages (`@page name` + `page: name`) make Chromium emit a
 * trailing blank sheet. A plain @page override on the print document does
 * not.
 */
export const PAYSLIP_PAGE_STYLE = `
@page {
  size: A4 portrait;
  margin: 12mm;
}
`;

/** Printable box shared by A4 and Letter at 12 mm margins. */
export const PAYSLIP_PRINT_WIDTH_MM = 186;
export const PAYSLIP_PRINT_HEIGHT_MM = 255;
