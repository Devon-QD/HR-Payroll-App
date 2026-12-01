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
import { CalendarPlus, CalendarRange, CircleCheck, Lock } from "lucide-react";

import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageShell } from "@/src/components/layout/page-shell";
import { MoneyAmount } from "@/src/components/money-amount";
import {
  RecordBand,
  RecordBandChip,
  RecordBandTabs,
  type RecordChipTone,
} from "@/src/components/record/record-band";
import {
  RailGroup,
  RailLine,
  RailStat,
  RecordShell,
  RecordSummaryRail,
} from "@/src/components/record/record-shell";
import { payRunStatusBadgeVariant } from "@/src/config/ui-colors";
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

const SECTION_LABEL: Record<PayRunEntityTabId, string> = {
  overview: "Pay run",
  paysheet: "Paysheet",
  payslips: "Payslips",
  payments: "Payments",
  ach: "ACH",
};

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

/** Muted meta — do not repeat period name (already the identity title). */
function workspaceMeta(chrome: PayRunWorkspaceChrome): string {
  const parts: string[] = [];
  if (chrome.runKind === "CORRECTION") parts.push("Correction");
  else if (chrome.runKind === "OFF_CYCLE") parts.push("Off-cycle");
  if (chrome.payeeGroupLabel) parts.push(chrome.payeeGroupLabel);
  parts.push(
    `${chrome.employeeCount} ${chrome.employeeCount === 1 ? "person" : "people"}`,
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

/** Overview rail: run totals and key dates (values already on the run). */
function PayRunSummaryRail({ chrome }: { chrome: PayRunWorkspaceChrome }) {
  const money = (value: string) => (
    <MoneyAmount value={Number(value)} currency={chrome.currency} size="sm" />
  );
  return (
    <RecordSummaryRail>
      <RailGroup title="Totals">
        <RailStat label="Gross" value={money(chrome.totalGross)} />
        <RailStat label="Deductions" value={money(chrome.totalDeductions)} />
        <RailStat label="Net pay" value={money(chrome.totalNet)} />
        <RailStat label="People" value={chrome.employeeCount} />
      </RailGroup>
      <RailGroup title="Period">
        <RailLine icon={CalendarRange} note={`${formatDisplayDate(chrome.periodStart)} – ${formatDisplayDate(chrome.periodEnd)}`}>
          {chrome.periodName}
        </RailLine>
      </RailGroup>
      <RailGroup title="Dates">
        <RailLine icon={CalendarPlus} note="Created">
          {formatStamp(chrome.createdAt)}
        </RailLine>
        <RailLine icon={CircleCheck} note="Approved">
          {formatStamp(chrome.approvedAt) ?? "Not yet"}
        </RailLine>
        <RailLine icon={Lock} note="Posted">
          {formatStamp(chrome.postedAt) ?? "Not yet"}
        </RailLine>
      </RailGroup>
    </RecordSummaryRail>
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
              eyebrow={`${chrome.runNumber} · ${SECTION_LABEL[current]}`}
              subtitle={workspaceMeta(chrome)}
              icon={<CalendarRange />}
              chips={
                <>
                  <RecordBandChip
                    label={chrome.statusLabel}
                    tone={statusTone(chrome.status)}
                  />
                  <RecordBandChip
                    label={`${formatDisplayDate(chrome.periodStart)} – ${formatDisplayDate(chrome.periodEnd)}`}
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
          {children}
        </PayRunHeaderActionsSlotContext.Provider>
        </RecordShell>
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
