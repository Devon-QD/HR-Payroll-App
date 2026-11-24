"use client";

import { Printer, X } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { closePrintView } from "@/src/lib/close-print-view";
import { JobDescriptionDocumentView } from "@/src/modules/hr/components/job-description-document-view";
import type { JobDescriptionDocumentModel } from "@/src/modules/hr/lib/job-description-document";

export function JobDescriptionPrintView({
  document,
  employeeName,
  closeHref,
}: {
  document: JobDescriptionDocumentModel;
  employeeName?: string | null;
  closeHref: string;
}) {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      window.print();
    }, 350);

    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="min-h-full bg-muted/40 print:bg-white">
      <div className="print:hidden sticky top-0 z-10 border-b border-border/70 bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="mx-auto flex max-w-[210mm] items-center justify-between gap-3">
          <p className="truncate text-sm font-medium text-foreground">
            {employeeName
              ? `${employeeName} · ${document.metaRows[0]?.value ?? "Job description"}`
              : document.metaRows[0]?.value ?? "Job description"}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <Button type="button" variant="outline" onClick={() => window.print()}>
              <Printer />
              Print
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => closePrintView(closeHref)}
            >
              <X />
              Close
            </Button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[210mm] bg-white px-6 py-8 print:max-w-none print:px-0 print:py-0">
        <JobDescriptionDocumentView document={document} />
      </div>
    </div>
  );
}
