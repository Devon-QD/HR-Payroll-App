"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { UserX, Wallet } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { EmptyState } from "@/src/components/layout/page-section";
import {
  OverflowMenu,
  type OverflowMenuItem,
} from "@/src/components/overflow-menu";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { PayRunPayslipRow } from "@/src/modules/payroll/components/pay-run-detail";
import type { PayRunDetail } from "@/src/modules/payroll/data/get-pay-runs";
import {
  isPayRunEditable,
  isPayRunPosted,
} from "@/src/modules/payroll/lib/pay-run-lifecycle";
import { PAYSLIP_BATCH_PRINT_ACTION_LABEL } from "@/src/modules/payroll/lib/payslip-print";
import { canReleasePayRunPayslips } from "@/src/modules/payroll/lib/payslip-release";
import { PayslipDeliveryOps } from "./payslip-delivery-ops";

function expandedStorageKey(runId: string) {
  return `payroll:pay-run-payslips-expanded:${runId}`;
}

function readExpandedIds(runId: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.sessionStorage.getItem(expandedStorageKey(runId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((value): value is string => typeof value === "string"),
    );
  } catch {
    return new Set();
  }
}

function writeExpandedIds(runId: string, ids: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      expandedStorageKey(runId),
      JSON.stringify([...ids]),
    );
  } catch {
    // Ignore quota / private-mode failures.
  }
}

export function PayRunPayslipsView({
  run,
  canManage = false,
}: {
  run: PayRunDetail;
  canManage?: boolean;
}) {
  const isPosted = isPayRunPosted(run.status);
  const canEdit = canManage && isPayRunEditable(run.status);
  const included = run.payslips.filter((slip) => !slip.isExcluded);
  const excluded = run.payslips.filter((slip) => slip.isExcluded);
  const allIds = useMemo(
    () => run.payslips.map((slip) => slip.id),
    [run.payslips],
  );
  const base = `/payroll/runs/${run.id}`;
  const showRelease =
    canManage && isPosted && canReleasePayRunPayslips(run.status);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setExpandedIds(readExpandedIds(run.id));
    setHydrated(true);
  }, [run.id]);

  useEffect(() => {
    if (!hydrated) return;
    writeExpandedIds(run.id, expandedIds);
  }, [expandedIds, hydrated, run.id]);

  const toggleExpanded = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const expandAll = useCallback(() => {
    setExpandedIds(new Set(allIds));
  }, [allIds]);

  const collapseAll = useCallback(() => {
    setExpandedIds(new Set());
  }, []);

  const allExpanded =
    allIds.length > 0 && allIds.every((id) => expandedIds.has(id));
  const anyExpanded = expandedIds.size > 0;

  const listOverflowItems: OverflowMenuItem[] = [
    ...(allIds.length > 0
      ? [
          {
            key: "expand-all",
            label: "Expand all",
            onSelect: expandAll,
            disabled: allExpanded,
          },
          {
            key: "collapse-all",
            label: "Collapse all",
            onSelect: collapseAll,
            disabled: !anyExpanded,
          },
        ]
      : []),
    ...(isPosted
      ? [
          {
            key: "zip",
            label: "Download ZIP · individual PDFs",
            href: `${base}/payslips/zip`,
            separatorBefore: allIds.length > 0,
          },
          {
            key: "print",
            label: PAYSLIP_BATCH_PRINT_ACTION_LABEL,
            href: `${base}/print`,
          },
        ]
      : []),
  ];

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
        <PageActionsEnd>
          <OverflowMenu label="Payslip actions" items={listOverflowItems} />
        </PageActionsEnd>
      </div>

      {showRelease ? (
        <PayslipDeliveryOps
          payRunId={run.id}
          summary={run.releaseSummary}
          canManage={canManage}
        />
      ) : null}

      {!isPosted ? (
        <p className="mb-6 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-muted-foreground">
          Batch ZIP download, branded PDF, print / Save PDF, and release unlock
          after this pay run is{" "}
          <span className="font-medium text-foreground">posted</span>. You can
          still view, print, exclude, or edit line items on draft slips below.
        </p>
      ) : null}

      <section className="mt-2">
        <div className="mb-4 flex items-center gap-2">
          <Wallet className="size-4 text-muted-foreground" />
          <SectionHeading>Included payslips</SectionHeading>
        </div>

        {included.length === 0 ? (
          <EmptyState
            title="No included payslips"
            description="Include employees on the pay run overview, then calculate the paysheet."
            action={
              <Button
                nativeButton={false}
                variant="outline"
                render={<Link href={base} />}
              >
                Open overview
              </Button>
            }
          />
        ) : (
          <div className="divide-y divide-border/70">
            {included.map((slip) => (
              <PayRunPayslipRow
                key={slip.id}
                runId={run.id}
                slip={slip}
                canEdit={canEdit}
                isPosted={isPosted}
                runKind={run.runKind}
                currency={run.currency}
                expanded={expandedIds.has(slip.id)}
                onToggle={() => toggleExpanded(slip.id)}
              />
            ))}
          </div>
        )}
      </section>

      {excluded.length > 0 ? (
        <section className="mt-10">
          <div className="mb-4 flex items-center gap-2">
            <UserX className="size-4 text-muted-foreground" />
            <SectionHeading>Excluded from this run</SectionHeading>
          </div>
          <div className="divide-y divide-border/70">
            {excluded.map((slip) => (
              <PayRunPayslipRow
                key={slip.id}
                runId={run.id}
                slip={slip}
                canEdit={canEdit}
                isPosted={isPosted}
                runKind={run.runKind}
                currency={run.currency}
                expanded={expandedIds.has(slip.id)}
                onToggle={() => toggleExpanded(slip.id)}
              />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
