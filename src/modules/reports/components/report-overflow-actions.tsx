"use client";

import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";

function withXlsxFormat(href: string): string {
  return href.includes("?") ? `${href}&format=xlsx` : `${href}?format=xlsx`;
}

type ReportOverflowActionsProps = {
  printHref: string;
  exportHref: string;
  printLabel?: string;
  /** Accessible label for the ⋮ trigger. */
  label?: string;
};

/** Download Excel in plain sight; Print and CSV behind the ⋮ menu. */
export function ReportOverflowActions({
  printHref,
  exportHref,
  printLabel = "Print",
  label = "Report actions",
}: ReportOverflowActionsProps) {
  const items: OverflowMenuItem[] = [
    {
      key: "print",
      label: printLabel,
      onSelect: () => {
        window.open(printHref, "_blank", "noopener,noreferrer");
      },
    },
    {
      key: "csv",
      label: "Download CSV",
      href: exportHref,
    },
  ];

  return (
    <PageActionsEnd>
      <ReportDownloadButton href={withXlsxFormat(exportHref)} />
      <OverflowMenu label={label} items={items} />
    </PageActionsEnd>
  );
}
