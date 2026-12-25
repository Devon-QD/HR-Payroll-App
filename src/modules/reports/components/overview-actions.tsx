"use client";

import { Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ReportDownloadButton } from "@/src/modules/reports/components/report-download-button";

export function OverviewActions() {
  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <ReportDownloadButton href="/reports/overview/export?format=xlsx" />
      <Button onClick={() => window.print()}>
        <Printer aria-hidden />
        Print Board pack
      </Button>
    </div>
  );
}
