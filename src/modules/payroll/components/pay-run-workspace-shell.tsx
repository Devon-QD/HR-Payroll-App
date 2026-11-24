"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { CircleCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PageShell } from "@/src/components/layout/page-shell";
import { StickyEntityContext } from "@/src/components/layout/sticky-entity-context";
import { payRunStatusBadgeVariant } from "@/src/config/ui-colors";
import type { PayRunWorkspaceChrome } from "@/src/modules/payroll/data/get-pay-run-workspace-chrome";
import {
  payRunEntityTabs,
  type PayRunEntityTabId,
} from "@/src/modules/payroll/lib/pay-run-entity-tabs";
import { isPayRunPosted } from "@/src/modules/payroll/lib/pay-run-lifecycle";
import { PayrollNav } from "./payroll-nav";

function resolveCurrentTab(pathname: string, payRunId: string): PayRunEntityTabId {
  const base = `/payroll/runs/${payRunId}`;
  if (pathname.startsWith(`${base}/paysheet`)) return "paysheet";
  if (pathname.startsWith(`${base}/payslips`)) return "payslips";
  if (pathname.startsWith(`${base}/payments`)) return "payments";
  if (pathname.startsWith(`${base}/ach`)) return "ach";
  return "overview";
}

function workspaceMeta(chrome: PayRunWorkspaceChrome): string {
  const kindSuffix =
    chrome.runKind === "CORRECTION"
      ? " · Correction"
      : chrome.runKind === "OFF_CYCLE"
        ? " · Off-cycle"
        : "";
  const groupSuffix = chrome.payeeGroupLabel
    ? ` · ${chrome.payeeGroupLabel}`
    : "";
  return `${chrome.periodName}${kindSuffix}${groupSuffix} · ${chrome.employeeCount} people`;
}

/**
 * Persistent shell for pay-run tabs. Layout keeps this mounted while Overview /
 * Paysheet / Payslips / Payments / ACH swap — fewer remounts and less
 * re-orientation between steps.
 */
export function PayRunWorkspaceShell({
  chrome,
  children,
}: {
  chrome: PayRunWorkspaceChrome;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const isPrint =
    pathname.endsWith("/print") || pathname.includes("/print/");

  if (isPrint) {
    return <>{children}</>;
  }

  const current = resolveCurrentTab(pathname, chrome.id);
  const isPosted = isPayRunPosted(chrome.status);

  return (
    <PageShell size="lg">
      <PayrollNav />

      <StickyEntityContext
        title={chrome.runNumber}
        meta={workspaceMeta(chrome)}
        badge={
          <Badge variant={payRunStatusBadgeVariant(chrome.status)}>
            {isPosted ? (
              <>
                <CircleCheck />
                {chrome.statusLabel}
              </>
            ) : (
              chrome.statusLabel
            )}
          </Badge>
        }
        tabs={[...payRunEntityTabs(chrome.id, current)]}
      />

      {children}
    </PageShell>
  );
}
