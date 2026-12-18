"use client";

import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { CalendarRange } from "lucide-react";

import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { MoneyAmount } from "@/src/components/money-amount";
import {
  RecordBand,
  RecordBandChip,
  RecordBandTabs,
  type RecordChipTone,
} from "@/src/components/record/record-band";
import { RecordShell } from "@/src/components/record/record-shell";
import {
  QuickFact,
  QuickFacts,
  QuickFactsGroup,
} from "@/src/components/record/detail";
import { payRunStatusBadgeVariant } from "@/src/config/ui-colors";
import {
  PayRunGrossTrend,
  PayRunMoneySplit,
  PayRunProgress,
} from "@/src/modules/payroll/components/pay-run-overview-visuals";
import { formatDisplayDate } from "@/src/lib/format";
import type { PayRunWorkspaceChrome } from "@/src/modules/payroll/data/get-pay-run-workspace-chrome";
import {
  payRunEntityTabs,
  type PayRunEntityTabId,
} from "@/src/modules/payroll/lib/pay-run-entity-tabs";
import {
  PAYROLL_HEADER_ACTIONS_SLOT_CLASS,
  PAYROLL_SHELL_SIZE,
} from "@/src/modules/payroll/lib/payroll-shell";

const PayRunHeaderActionsSlotContext = createContext<string | null>(null);

/**
 * Portals primary actions + ⋮ onto the workspace identity row (not below tabs).
 * Overview mounts this; other tabs leave the slot empty.
 */
export function PayRunWorkspaceHeaderActions({
  children,
}: {
  children: ReactNode;
}) {
  const slotId = useContext(PayRunHeaderActionsSlotContext);
  const [target, setTarget] = useState<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!slotId) {
      setTarget(null);
      return;
    }
    setTarget(document.getElementById(slotId));
  }, [slotId]);

  if (!target) return null;
  return createPortal(children, target);
}

function resolveCurrentTab(pathname: string, payRunId: string): PayRunEntityTabId {
  const base = `/payroll/runs/${payRunId}`;
  if (pathname.startsWith(`${base}/paysheet`)) return "paysheet";
  if (pathname.startsWith(`${base}/payslips`)) return "payslips";
  if (pathname.startsWith(`${base}/payments`)) return "payments";
  if (pathname.startsWith(`${base}/ach`)) return "ach";
  return "overview";
}

/**
 * Band subtitle: run kind, payee group and the period dates. The period name
 * is the title; run # and people are quick facts.
 */
function workspaceMeta(chrome: PayRunWorkspaceChrome): string {
  const parts: string[] = [];
  if (chrome.runKind === "CORRECTION") parts.push("Correction");
  else if (chrome.runKind === "OFF_CYCLE") parts.push("Off-cycle");
  if (chrome.payeeGroupLabel) parts.push(chrome.payeeGroupLabel);
  parts.push(
    `${formatDisplayDate(chrome.periodStart)} – ${formatDisplayDate(chrome.periodEnd)}`,
  );
  return parts.join(" · ");
}

function statusTone(status: string): RecordChipTone {
  switch (payRunStatusBadgeVariant(status)) {
    case "success":
      return "success";
    case "warning":
      return "warning";
    case "destructive":
      return "danger";
    default:
      return "neutral";
  }
}

function formatStamp(value: string | null): string | null {
  if (!value) return null;
  return new Intl.DateTimeFormat("en-TT", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: process.env.NEXT_PUBLIC_APP_TIME_ZONE || "America/Port_of_Spain",
  }).format(new Date(value));
}

/**
 * Overview quick facts: run #, people, totals and key dates. The period name
 * is the band title and its dates the band subtitle, so neither repeats here.
 */
function PayRunSummaryRail({ chrome }: { chrome: PayRunWorkspaceChrome }) {
  const money = (value: string) => (
    <MoneyAmount value={Number(value)} currency={chrome.currency} size="sm" />
  );
  return (
    <QuickFacts>
      <QuickFactsGroup title="Quick facts">
        <QuickFact label="Run #" value={chrome.runNumber} />
        <QuickFact label="People" value={chrome.employeeCount} />
      </QuickFactsGroup>
      <QuickFactsGroup title="Totals">
        <QuickFact label="Gross" value={money(chrome.totalGross)} />
        <QuickFact label="Deductions" value={money(chrome.totalDeductions)} />
        <QuickFact label="Net pay" value={money(chrome.totalNet)} />
      </QuickFactsGroup>
      <QuickFactsGroup title="Dates">
        <QuickFact label="Created" value={formatStamp(chrome.createdAt)} />
        <QuickFact label="Approved" value={formatStamp(chrome.approvedAt) ?? "Not yet"} />
        <QuickFact label="Posted" value={formatStamp(chrome.postedAt) ?? "Not yet"} />
      </QuickFactsGroup>
      <QuickFactsGroup title="At a glance">
        <div className="space-y-5 py-1">
          <PayRunMoneySplit
            gross={Number(chrome.totalGross)}
            deductions={Number(chrome.totalDeductions)}
            net={Number(chrome.totalNet)}
            currency={chrome.currency}
          />
          {/* Corrections and off-cycle runs aren't part of the regular trend. */}
          {chrome.runKind === "REGULAR" ? (
            <PayRunGrossTrend points={chrome.recentGross} currency={chrome.currency} />
          ) : null}
        </div>
      </QuickFactsGroup>
    </QuickFacts>
  );
}

/**
 * Persistent shell for pay-run tabs. Layout keeps this mounted while Overview /
 * Paysheet / Payslips / Payments / ACH swap — identity row + section tabs, no
 * second hub title or PayrollNav (AppHeader crumbs own escape).
 * Shell width + actions reservation match PayrollSectionChrome so hub → run
 * does not shift the content column.
 */
export function PayRunWorkspaceShell({
  chrome,
  children,
}: {
  chrome: PayRunWorkspaceChrome;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const rawSlotId = useId();
  const actionsSlotId = `pay-run-actions-${rawSlotId.replace(/:/g, "")}`;
  const isPrint =
    pathname.endsWith("/print") || pathname.includes("/print/");

  const crumbLabels = useMemo(
    () => ({
      [`/payroll/runs/${chrome.id}`]: chrome.runNumber,
    }),
    [chrome.id, chrome.runNumber],
  );

  if (isPrint) {
    return <>{children}</>;
  }

  const current = resolveCurrentTab(pathname, chrome.id);
  const tabs = payRunEntityTabs(chrome.id, current);

  return (
    <BreadcrumbLabelOverridesProvider labels={crumbLabels}>
      <PageShell size={PAYROLL_SHELL_SIZE}>
        <RecordShell
          band={
            <RecordBand
              title={chrome.periodName}
              subtitle={workspaceMeta(chrome)}
              icon={<CalendarRange />}
              chips={
                <>
                  <RecordBandChip
                    label={chrome.statusLabel}
                    tone={statusTone(chrome.status)}
                  />
                </>
              }
              actions={
                <div
                  id={actionsSlotId}
                  className={PAYROLL_HEADER_ACTIONS_SLOT_CLASS}
                />
              }
              tabs={
                <RecordBandTabs
                  ariaLabel="Pay run sections"
                  scroll={false}
                  tabs={tabs.map((tab) => ({ ...tab, id: tab.href }))}
                />
              }
            />
          }
          rail={current === "overview" ? <PayRunSummaryRail chrome={chrome} /> : undefined}
        >
        <PayRunHeaderActionsSlotContext.Provider value={actionsSlotId}>
          <PayRunProgress
            className="mb-4"
            status={chrome.status}
            createdAt={chrome.createdAt}
            approvedAt={chrome.approvedAt}
            postedAt={chrome.postedAt}
            people={chrome.people}
          />
          {chrome.approvalNote ? (
            <p className="-mt-3 mb-4 text-xs text-muted-foreground">
              Approval note: <span className="text-foreground">{chrome.approvalNote}</span>
            </p>
          ) : null}
          {children}
        </PayRunHeaderActionsSlotContext.Provider>
        </RecordShell>
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
