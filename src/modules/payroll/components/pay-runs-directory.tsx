"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarRange, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { type OverflowMenuItem } from "@/src/components/overflow-menu";
import { DataTable } from "@/src/components/app/collection";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { MoneyAmount } from "@/src/components/money-amount";
import { UI_MOTION, UI_SURFACE } from "@/src/config/ui-typography";
import { formatDisplayDate } from "@/src/lib/format";
import type {
  PayRunListItem,
  PayRunStatusDirectoryFilter,
} from "@/src/modules/payroll/data/get-pay-runs";
import {
  isPayRunClosed,
  isPayRunPosted,
  payRunStatusLabel,
} from "@/src/modules/payroll/lib/pay-run-lifecycle";
import {
  type PayRunPayeeGroupValue,
  payRunPayeeGroupLabel,
} from "@/src/modules/payroll/lib/pay-run-payee-group";
import { PayrollHubHeaderActions } from "./payroll-section-chrome";

type PayRunsDirectoryFilters = {
  status: PayRunStatusDirectoryFilter | null;
  payeeGroup: PayRunPayeeGroupValue | null;
};

function payRunsHref(filters: {
  status?: PayRunStatusDirectoryFilter | null;
  payeeGroup?: PayRunPayeeGroupValue | null;
}): string {
  const query = new URLSearchParams();
  if (filters.status) {
    query.set("status", filters.status);
  }
  if (filters.payeeGroup) {
    query.set("payeeGroup", filters.payeeGroup);
  }
  const encoded = query.toString();
  return encoded ? `/payroll/runs?${encoded}` : "/payroll/runs";
}

function payRunRowOverflowItems(
  run: PayRunListItem,
  canManage: boolean,
): OverflowMenuItem[] {
  const base = `/payroll/runs/${run.id}`;
  const posted = isPayRunPosted(run.status);
  const items: OverflowMenuItem[] = [
    { key: "open", label: "Open", href: base },
    { key: "paysheet", label: "Paysheet", href: `${base}/paysheet` },
    { key: "payslips", label: "Payslips", href: `${base}/payslips` },
    { key: "payments", label: "Payments", href: `${base}/payments` },
  ];

  if (canManage && posted) {
    items.push({
      key: "ach",
      label: "Generate ACH",
      href: `${base}/ach`,
      separatorBefore: true,
    });
  }

  return items;
}

function formatDate(iso: string | null) {
  return formatDisplayDate(iso, { fallback: "—" });
}

function runKindLabel(kind: PayRunListItem["runKind"]) {
  switch (kind) {
    case "CORRECTION":
      return "Correction";
    case "OFF_CYCLE":
      return "Off-cycle";
    default:
      return null;
  }
}

function statusMetaClass(status: PayRunListItem["status"]): string {
  switch (status) {
    case "DRAFT":
      return "font-semibold text-muted-foreground";
    case "APPROVED":
    case "POSTED":
    case "RECONCILED":
      return "font-semibold text-success";
    case "CLOSED":
      return "font-semibold text-muted-foreground";
    default:
      return "font-semibold text-muted-foreground";
  }
}

function DirectoryFilterBar({
  label,
  segments,
}: {
  label: string;
  segments: Array<{
    key: string;
    label: string;
    href: string;
    active: boolean;
  }>;
}) {
  return (
    <nav
      aria-label={label}
      className="inline-flex max-w-full flex-wrap rounded-xl border border-border bg-card"
    >
      {segments.map((segment, index) => (
        <Link
          key={segment.key}
          href={segment.href}
          aria-current={segment.active ? "page" : undefined}
          className={cn(
            "inline-flex min-h-10 items-center px-3 py-2 text-sm xl:min-h-0 xl:py-1.5",
            UI_MOTION.interactive,
            index > 0 && "border-l border-border",
            segment.active
              ? "bg-muted font-medium text-foreground"
              : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
          )}
        >
          {segment.label}
        </Link>
      ))}
    </nav>
  );
}

function DeletedPayRunToast({
  deletedRunNumber,
}: {
  deletedRunNumber: string | null;
}) {
  const router = useRouter();
  const shownRef = useRef(false);

  useEffect(() => {
    if (!deletedRunNumber || shownRef.current) {
      return;
    }

    shownRef.current = true;
    toast.success(`Draft pay run ${deletedRunNumber} deleted.`);
    router.replace("/payroll/runs");
  }, [deletedRunNumber, router]);

  return null;
}

export function PayRunsDirectory({
  runs,
  canManage,
  deletedRunNumber = null,
  filters,
  problemSummaries = {},
}: {
  runs: PayRunListItem[];
  /** Open runs: "1 to fix, 2 to check", from each run's problem list. */
  problemSummaries?: Record<string, string>;
  canManage: boolean;
  deletedRunNumber?: string | null;
  filters: PayRunsDirectoryFilters;
}) {
  const statusSegments = [
    {
      key: "all",
      label: "All",
      href: payRunsHref({ payeeGroup: filters.payeeGroup }),
      active: filters.status == null,
    },
    {
      key: "DRAFT",
      label: "Draft",
      href: payRunsHref({ status: "DRAFT", payeeGroup: filters.payeeGroup }),
      active: filters.status === "DRAFT",
    },
    {
      key: "POSTED",
      label: "Posted",
      href: payRunsHref({ status: "POSTED", payeeGroup: filters.payeeGroup }),
      active: filters.status === "POSTED",
    },
    {
      key: "CLOSED",
      label: "Closed",
      href: payRunsHref({ status: "CLOSED", payeeGroup: filters.payeeGroup }),
      active: filters.status === "CLOSED",
    },
  ];

  const payeeSegments = [
    {
      key: "all",
      label: "All",
      href: payRunsHref({ status: filters.status }),
      active: filters.payeeGroup == null,
    },
    {
      key: "EMPLOYEE",
      label: "Employees",
      href: payRunsHref({ status: filters.status, payeeGroup: "EMPLOYEE" }),
      active: filters.payeeGroup === "EMPLOYEE",
    },
    {
      key: "BOARD",
      label: "Board",
      href: payRunsHref({ status: filters.status, payeeGroup: "BOARD" }),
      active: filters.payeeGroup === "BOARD",
    },
  ];

  const hasActiveFilters = filters.status != null || filters.payeeGroup != null;
  const emptyMessage = hasActiveFilters
    ? "No pay runs match these filters."
    : canManage
      ? "No pay runs yet. Start one with New period: a monthly run for employees or board members."
      : "No pay runs yet.";

  return (
    <>
      <DeletedPayRunToast deletedRunNumber={deletedRunNumber} />

      {canManage ? (
        <PayrollHubHeaderActions>
          <Button
            nativeButton={false}
            render={<Link href="/payroll/runs/new" />}
          >
            <Plus />
            New period
          </Button>
        </PayrollHubHeaderActions>
      ) : null}

      <section>
        <div className="mb-4 flex items-center gap-2">
          <SectionHeading icon={CalendarRange}>Runs & periods</SectionHeading>
        </div>

        <div className={cn(UI_SURFACE.filterBar, "mb-4 flex flex-wrap gap-3")}>
          <DirectoryFilterBar
            label="Filter by status"
            segments={statusSegments}
          />
          <DirectoryFilterBar
            label="Filter by payee group"
            segments={payeeSegments}
          />
        </div>

        <DataTable
          caption="Pay runs"
          rows={runs}
          getRowId={(run) => run.id}
          rowHref={(run) => `/payroll/runs/${run.id}`}
          rowLabel={(run) => `Open ${run.runNumber}`}
          rowClassName={(run) =>
            isPayRunClosed(run.status) ? "opacity-70" : undefined
          }
          rowActions={(run) =>
            payRunRowOverflowItems(run, canManage).map((item) => ({
              key: item.key,
              label: item.label,
              href: item.href ?? `/payroll/runs/${run.id}`,
              separated: item.separatorBefore,
            }))
          }
          url={{
            basePath: "/payroll/runs",
            params: {
              status: filters.status ?? undefined,
              payeeGroup: filters.payeeGroup ?? undefined,
            },
          }}
          empty={
            <HubEmptyState
              message={emptyMessage}
              action={
                canManage && !hasActiveFilters ? (
                  <Button nativeButton={false} render={<Link href="/payroll/runs/new" />}>
                    <Plus />
                    New period
                  </Button>
                ) : undefined
              }
            />
          }
          columns={[
            {
              id: "run",
              header: "Run",
              cell: (run) => {
                const groupLabel =
                  run.payeeGroupLabel ??
                  payRunPayeeGroupLabel(run.payeeGroup) ??
                  "Employees";
                const kind = runKindLabel(run.runKind);
                return (
                  <>
                    <span
                      className={cn(
                        "font-medium",
                        isPayRunClosed(run.status) && "text-foreground/80",
                      )}
                    >
                      {run.runNumber}
                    </span>
                    <p className="mt-1 text-sm text-muted-foreground">
                      <span>{run.period.name}</span>
                      <span aria-hidden="true"> · </span>
                      <span className={statusMetaClass(run.status)}>
                        {payRunStatusLabel(run.status)}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>
                        {groupLabel === "Board members" ? "Board" : groupLabel}
                      </span>
                      {kind ? (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>{kind}</span>
                        </>
                      ) : null}
                      {problemSummaries[run.id] ? (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-warning-ink" data-testid="pay-run-problem-summary">
                            {problemSummaries[run.id]}
                          </span>
                        </>
                      ) : null}
                    </p>
                  </>
                );
              },
            },
            {
              id: "gross",
              header: "Gross",
              align: "end",
              cell: (run) => (
                <MoneyAmount value={run.totalGross} currency={run.currency} size="sm" />
              ),
            },
            {
              id: "net",
              header: "Net",
              align: "end",
              cell: (run) => (
                <MoneyAmount value={run.totalNet} currency={run.currency} size="sm" />
              ),
            },
            {
              id: "date",
              header: "Posted / created",
              nowrap: true,
              cell: (run) => {
                const posted = isPayRunPosted(run.status);
                return (
                  <>
                    <span className="text-xs text-muted-foreground">
                      {posted ? "Posted" : "Created"}
                    </span>
                    <p className="text-sm font-medium">
                      {formatDate(posted ? run.postedAt : run.createdAt)}
                    </p>
                  </>
                );
              },
            },
          ]}
        />
      </section>
    </>
  );
}
