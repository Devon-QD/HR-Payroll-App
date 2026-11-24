/**
 * Inline @page for payslip print / PDF.
 *
 * Named CSS pages (`@page payslip-letter` + `page: payslip-letter`) make
 * Chromium emit a trailing blank Letter sheet. A plain @page override on the
 * print document does not.
 */
export const PAYSLIP_LETTER_PAGE_STYLE = `
@page {
  size: letter portrait;
  margin: 0.5in;
}
`;
