import type { ReactNode } from "react";

import { ReportOpened } from "@/src/modules/reports/components/report-opened";

export default function ReportsLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <ReportOpened />
    </>
  );
}
