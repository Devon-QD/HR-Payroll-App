import Link from "next/link";
import { Check } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/src/components/app/collection";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { OverflowMenu, type OverflowMenuItem } from "@/src/components/overflow-menu";
import {
  PAY_RUN_PAYEE_GROUP_OPTIONS,
  payRunPayeeGroupLabel,
  type PayRunPayeeGroupValue,
} from "@/src/modules/payroll/lib/pay-run-payee-group";
import { PAYSLIP_BATCH_PRINT_ACTION_LABEL } from "@/src/modules/payroll/lib/payslip-print";
import { isBankingReadinessIssue } from "@/src/modules/payroll/lib/payroll-readiness-fix-forward";
import type { PayrollReadinessData, PayrollReadinessRow } from "@/src/modules/payroll/lib/payroll-readiness-types";
import {
  readinessIssues,
  readinessNextStep,
  readinessState,
  shortReadinessIssue,
  sortByReadiness,
  type PayrollReadinessView,
} from "@/src/modules/payroll/lib/payroll-readiness-view";

import { PayrollHubHeaderActions } from "./payroll-section-chrome";
import { SegmentLinks } from "./segment-links";

const IMPORT_HREF = "/payroll/payment-instructions/import";

function payrollHref(payeeGroup: PayRunPayeeGroupValue | null, view: PayrollReadinessView): string {
  const query = new URLSearchParams();
  if (payeeGroup) query.set("payeeGroup", payeeGroup);
  if (view !== "all") query.set("view", view);
  const encoded = query.toString();
  return encoded ? `/payroll?${encoded}` : "/payroll";
}

function ReadinessStatus({ row }: { row: PayrollReadinessRow }) {
  const state = readinessState(row);
  if (state === "blocked") {
    return (
      <Badge variant="destructive" title="Left out of pay runs until fixed.">
        Can&apos;t be paid
      </Badge>
    );
  }
  if (state === "check") {
    return (
      <Badge variant="warning" title="Can be paid. Fix these when you can.">
        Ready · {row.softWarnings.length} to check
      </Badge>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-success">
      <Check className="size-4" aria-hidden />
      Ready
    </span>
  );
}

/** Phone rows: what to fix and the button for it, only for people with something to fix. */
function PhoneFix({ row, canManage }: { row: PayrollReadinessRow; canManage: boolean }) {
  const issues = readinessIssues(row);
  const step = canManage ? readinessNextStep(row) : null;
  if (issues.length === 0) return null;
  return (
    <span className="mt-0.5 block space-y-2 md:hidden">
      <span className="block text-xs font-normal text-muted-foreground">{issues.map(shortReadinessIssue).join(" · ")}</span>
      {step ? (
        <Button nativeButton={false} variant="outline" render={<Link href={step.href} aria-label={`${step.label}: ${row.displayName}`} />}>
          {step.label}
        </Button>
      ) : null}
    </span>
  );
}

/** Who can be paid in the next pay run, and what to fix first. */
export function PayrollReadinessDirectory({
  data,
  payeeGroup = null,
  view = "all",
  canManage,
  canImportPaymentInstructions = false,
}: {
  data: PayrollReadinessData;
  payeeGroup?: PayRunPayeeGroupValue | null;
  view?: PayrollReadinessView;
  canManage: boolean;
  /** Offer the bulk import when bank details stop someone being paid. */
  canImportPaymentInstructions?: boolean;
}) {
  const groupLabel = payRunPayeeGroupLabel(payeeGroup);
  const rows = sortByReadiness(data.rows).filter((row) => view === "all" || readinessState(row) === view);
  const countOf = (state: PayrollReadinessView) =>
    state === "all" ? data.rows.length : data.rows.filter((row) => readinessState(row) === state).length;
  const groupCount = (value: string) => data.groupCounts.find((group) => group.value === value)?.count ?? 0;
  const bankingBlocked = data.rows.some((row) => !row.isReady && row.blockingIssues.some(isBankingReadinessIssue));

  const overflowItems: OverflowMenuItem[] = [
    ...(data.readyCount > 0
      ? [
          {
            key: "print-ready",
            label: `${PAYSLIP_BATCH_PRINT_ACTION_LABEL}${groupLabel ? ` · ${groupLabel}` : ""}`,
            href: payeeGroup ? `/payroll/print/ready?payeeGroup=${payeeGroup}` : "/payroll/print/ready",
          },
        ]
      : []),
    ...(canImportPaymentInstructions && bankingBlocked
      ? [{ key: "import-payment-instructions", label: "Bulk import payment instructions", href: IMPORT_HREF }]
      : []),
  ];

  return (
    <>
      {overflowItems.length > 0 ? (
        <PayrollHubHeaderActions>
          <PageActionsEnd>
            <OverflowMenu label="Payroll readiness actions" items={overflowItems} />
          </PageActionsEnd>
        </PayrollHubHeaderActions>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <SegmentLinks
          label="Show by readiness"
          items={(
            [
              ["all", "All"],
              ["blocked", "Can't be paid"],
              ["check", "To check"],
              ["ready", "Ready"],
            ] as const
          ).map(([key, label]) => ({ key, label, count: countOf(key), href: payrollHref(payeeGroup, key), active: view === key }))}
        />
        <SegmentLinks
          label="Show by group"
          items={[
            {
              key: "everyone",
              label: "Everyone",
              count: data.groupCounts.reduce((sum, group) => sum + group.count, 0),
              href: payrollHref(null, view),
              active: payeeGroup == null,
            },
            ...PAY_RUN_PAYEE_GROUP_OPTIONS.filter(
              (option) => option.value === "EMPLOYEE" || option.value === "BOARD" || groupCount(option.value) > 0,
            ).map((option) => ({
              key: option.value,
              label: option.label,
              count: groupCount(option.value),
              href: payrollHref(option.value, view),
              active: payeeGroup === option.value,
            })),
          ]}
        />
      </div>

      <DataTable
        caption="Payroll readiness"
        rows={rows}
        getRowId={(row) => row.employeeId}
        rowLabel={(row) => row.displayName}
        rowActions={(row) => [
          { key: "payslip", label: "Payslip", href: `/payroll/employees/${row.employeeId}/payslip?from=payroll` },
          ...(canManage ? [{ key: "setup", label: "Setup", href: `/payroll/employees/${row.employeeId}` }] : []),
        ]}
        cardLayout="list"
        minWidthClassName="md:min-w-[860px]"
        stickyHeader={false}
        empty={<HubEmptyState message={view !== "all" || payeeGroup ? "Nobody matches this choice." : "No active people found."} />}
        columns={[
          {
            id: "person",
            header: "Person",
            interactive: true,
            cell: (row) => (
              <>
                <Link href={`/payroll/employees/${row.employeeId}`} className="font-medium hover:underline">
                  {row.displayName}
                </Link>
                <span className="hidden text-xs font-normal text-muted-foreground md:block">{row.employeeNumber}</span>
                <PhoneFix row={row} canManage={canManage} />
              </>
            ),
          },
          {
            id: "department",
            header: "Department",
            card: "hidden",
            cell: (row) => row.departmentName ?? (row.workforceCategory === "BOARD" ? "Board" : "Unassigned"),
          },
          { id: "status", header: "Status", card: "badges", cell: (row) => <ReadinessStatus row={row} /> },
          {
            id: "fix",
            header: "What to fix",
            card: "hidden",
            cell: (row) => {
              const issues = readinessIssues(row);
              return issues.length === 0 ? (
                <span className="text-muted-foreground">Nothing to fix</span>
              ) : (
                <span title={issues.join(" ")}>{issues.map(shortReadinessIssue).join(" · ")}</span>
              );
            },
          },
          {
            id: "next",
            header: "Next step",
            card: "hidden",
            interactive: true,
            cell: (row) => {
              const step = canManage ? readinessNextStep(row) : null;
              if (!step) {
                // The file belongs to HR; payroll has nothing to press.
                return (
                  <span className="text-muted-foreground">
                    {row.softWarnings.some((issue) => issue.startsWith("Employee file")) ? "HR to finish the file" : "None"}
                  </span>
                );
              }
              return (
                <Button nativeButton={false} size="sm" variant="outline" render={<Link href={step.href} aria-label={`${step.label}: ${row.displayName}`} />}>
                  {step.label}
                </Button>
              );
            },
          },
        ]}
      />
    </>
  );
}
