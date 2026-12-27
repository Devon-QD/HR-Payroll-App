import type { ReactNode } from "react";
import { CircleCheck, Download, Printer } from "lucide-react";
import Link from "@/src/components/app/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { Term } from "@/src/components/ui/term";
import { payslipStatusBadgeVariant } from "@/src/config/ui-colors";
import type { PayslipDocumentMeta } from "@/src/modules/payroll/data/get-employee-payslip-preview";
import { PayslipDocument } from "@/src/modules/payroll/components/payslip-document";
import {
  PAYSLIP_PDF_DOWNLOAD_LABEL,
  PAYSLIP_PRINT_ACTION_LABEL,
} from "@/src/modules/payroll/lib/payslip-print";
import type { PayslipPreview } from "@/src/modules/payroll/lib/payslip-preview";
import type {
  PayslipYtdBreakdown,
  PayslipYtdTotals,
} from "@/src/modules/payroll/lib/payslip-ytd";
import type { ProjectedTaxYearPosition } from "@/src/modules/payroll/lib/projected-tax-year-position";

export function PayslipPreviewView({
  payslip,
  meta,
  ytd = null,
  ytdBreakdown = null,
  projectedTaxYearPosition = null,
  setupHref,
  printHref,
  printLabel = PAYSLIP_PRINT_ACTION_LABEL,
  pdfHref,
  pdfLabel = PAYSLIP_PDF_DOWNLOAD_LABEL,
  title = "Payslip preview",
  description,
  isOfficial = false,
  isPreviewFallback = false,
  /** Skip PageShell + page header when nested under `/me` layout. */
  embedded = false,
  /**
   * When true (pay-run workspace), omit page header — parent identity +
   * AppHeader crumbs own navigation.
   */
  nestUnderWorkspace = false,
  explained,
}: {
  payslip: PayslipPreview;
  meta: PayslipDocumentMeta;
  ytd?: PayslipYtdTotals | null;
  ytdBreakdown?: PayslipYtdBreakdown | null;
  projectedTaxYearPosition?: ProjectedTaxYearPosition | null;
  /** Optional link to payroll setup (manage users). */
  setupHref?: string;
  printHref: string;
  printLabel?: string;
  /** Server Playwright PDF download (branded A4 layout). */
  pdfHref?: string;
  pdfLabel?: string;
  title?: string;
  description?: string;
  isOfficial?: boolean;
  /** When true, clearly labels that no posted payslip exists yet. */
  isPreviewFallback?: boolean;
  embedded?: boolean;
  nestUnderWorkspace?: boolean;
  /** Plain words for the person it belongs to, above the payslip. */
  explained?: ReactNode;
}) {
  const headerDescription =
    description ??
    `${payslip.period.label}${
      isOfficial ? " · Posted" : isPreviewFallback ? " · Preview" : ""
    }`;

  const actions = (
    <PageActionsEnd>
      {pdfHref ? (
        <Button
          nativeButton={false}
          variant="outline"
          render={<Link href={pdfHref} />}
        >
          <Download />
          {pdfLabel}
        </Button>
      ) : null}
      <Button
        nativeButton={false}
        variant="outline"
        render={<Link href={printHref} target="_blank" />}
      >
        <Printer />
        {printLabel}
      </Button>
      {setupHref ? (
        <OverflowMenu
          label="Payslip actions"
          items={[
            {
              key: "setup",
              label: "Payroll setup",
              href: setupHref,
            },
          ]}
        />
      ) : null}
    </PageActionsEnd>
  );

  const body = (
    <>
      {embedded ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-medium">{title}</p>
            <p className="text-xs text-muted-foreground">{headerDescription}</p>
          </div>
          {actions}
        </div>
      ) : nestUnderWorkspace ? (
        <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
          {actions}
        </div>
      ) : (
        <PageHeader
          code={payslip.employee.employeeNumber}
          title={payslip.employee.displayName}
          section="Payslip"
          description={headerDescription}
          actions={actions}
        />
      )}

      {isOfficial ? (
        <section className="mb-4">
          <Badge variant={payslipStatusBadgeVariant("POSTED")}>
            <CircleCheck />
            Posted payslip
          </Badge>
        </section>
      ) : isPreviewFallback ? (
        <section className="mb-4">
          <Badge variant="outline">Preview — no posted payslip yet</Badge>
          <p className="mt-2 text-sm text-muted-foreground">
            Showing a live preview because no posted pay run exists for you yet.
            Official history appears here after payroll posts a run.
          </p>
        </section>
      ) : payslip.warnings.length === 0 ? (
        <section className="mb-4">
          <Badge variant="success">
            <CircleCheck />
            Ready for preview
          </Badge>
        </section>
      ) : null}

      {explained}

      {/* Screen only: the payslip itself stays a clean printable document. */}
      <p className="mb-3 text-xs text-muted-foreground print:hidden" data-slot="payslip-words">
        Words on this payslip: <Term code="PAYE">PAYE</Term> (income tax) ·{" "}
        <Term code="NIS">NIS</Term> · <Term code="HS">Health surcharge</Term> ·{" "}
        <Term code="YTD">Year to date</Term>
      </p>

      <div className="payslip-print-page payslip-print-letter w-full min-w-0">
        <div className="mx-auto w-full min-w-0 max-w-[210mm]">
          <div className="payslip-sheet min-w-0 overflow-x-auto">
            <PayslipDocument
              payslip={payslip}
              meta={meta}
              ytd={ytd}
              ytdBreakdown={ytdBreakdown}
              projectedTaxYearPosition={projectedTaxYearPosition}
              showWarnings={!isOfficial && payslip.warnings.length > 0}
              isOfficial={isOfficial}
            />
          </div>
        </div>
      </div>
    </>
  );

  if (embedded || nestUnderWorkspace) {
    return body;
  }

  return <PageShell size="md">{body}</PageShell>;
}
