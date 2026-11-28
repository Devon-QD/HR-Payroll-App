"use client";

import { toast } from "sonner";

import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";

function withXlsxFormat(href: string): string {
  return href.includes("?") ? `${href}&format=xlsx` : `${href}?format=xlsx`;
}

async function downloadXlsx(href: string) {
  try {
    const response = await fetch(href, {
      method: "GET",
      credentials: "same-origin",
    });
    if (!response.ok) {
      throw new Error(`Download failed (${response.status})`);
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (
      !contentType.includes(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ) &&
      !contentType.includes("application/octet-stream")
    ) {
      throw new Error(
        "Server did not return an Excel file. Refresh the page and try again.",
      );
    }

    const blob = await response.blob();
    const disposition = response.headers.get("content-disposition");
    const matched = disposition?.match(/filename="([^"]+)"/i);
    const fileName = matched?.[1] ?? "download.xlsx";

    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
  } catch (error) {
    console.error(error);
    const message =
      error instanceof Error && error.message
        ? error.message
        : "Could not download the file. Try again.";
    toast.error(message);
  }
}

type ReportOverflowActionsProps = {
  printHref: string;
  exportHref: string;
  printLabel?: string;
  /** Accessible label for the ⋮ trigger. */
  label?: string;
};

/**
 * Collapses Print / CSV / XLSX header tools into a single OverflowMenu.
 */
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
    {
      key: "xlsx",
      label: "Download XLSX",
      onSelect: () => {
        void downloadXlsx(withXlsxFormat(exportHref));
      },
    },
  ];

  return <OverflowMenu label={label} items={items} />;
}
