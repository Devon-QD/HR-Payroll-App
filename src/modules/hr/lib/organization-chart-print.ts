/**
 * Org-chart print helpers — legal landscape page + measured scale-to-fit.
 */

/** Legal landscape content box with 0.4in margins (CSS reference pixels). */
export const ORG_CHART_PRINT_PAGE = {
  widthIn: 14,
  heightIn: 8.5,
  marginIn: 0.4,
  cssPxPerIn: 96,
} as const;

export function orgChartPrintableSizePx(): { width: number; height: number } {
  const contentW =
    (ORG_CHART_PRINT_PAGE.widthIn - ORG_CHART_PRINT_PAGE.marginIn * 2) *
    ORG_CHART_PRINT_PAGE.cssPxPerIn;
  const contentH =
    (ORG_CHART_PRINT_PAGE.heightIn - ORG_CHART_PRINT_PAGE.marginIn * 2) *
    ORG_CHART_PRINT_PAGE.cssPxPerIn;
  return { width: contentW, height: contentH };
}

export function measureOrgChartPrintScale(
  contentWidth: number,
  contentHeight: number,
): number {
  const page = orgChartPrintableSizePx();
  const width = Math.max(1, contentWidth);
  const height = Math.max(1, contentHeight);
  return Math.min(1, page.width / width, page.height / height);
}

export const ORG_CHART_PRINT_PAGE_STYLE = `@page { size: legal landscape; margin: 0.4in; }`;
