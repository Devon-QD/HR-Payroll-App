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
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { BreadcrumbLabelOverridesProvider } from "@/src/components/layout/breadcrumb-label-overrides";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { cn } from "@/lib/utils";
import { payRunStatusBadgeVariant } from "@/src/config/ui-colors";
import { UI_MOTION, UI_SURFACE } from "@/src/config/ui-typography";
import type { PayRunWorkspaceChrome } from "@/src/modules/payroll/data/get-pay-run-workspace-chrome";
import {
  payRunEntityTabs,
  type PayRunEntityTabId,
} from "@/src/modules/payroll/lib/pay-run-entity-tabs";
import { isPayRunPosted } from "@/src/modules/payroll/lib/pay-run-lifecycle";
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
  const isPosted = isPayRunPosted(chrome.status);
  const tabs = payRunEntityTabs(chrome.id, current);

  return (
    <BreadcrumbLabelOverridesProvider labels={crumbLabels}>
      <PageShell size={PAYROLL_SHELL_SIZE}>
        <PageHeader
          code={chrome.runNumber}
          title={chrome.periodName}
          section={SECTION_LABEL[current]}
          description={workspaceMeta(chrome)}
          status={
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
          actions={
            <div
              id={actionsSlotId}
              className={PAYROLL_HEADER_ACTIONS_SLOT_CLASS}
            />
          }
        />

        <div
          data-slot="sticky-entity-context"
          className={cn(UI_SURFACE.stickyEntityContext, "-mt-1")}
        >
          <nav
            aria-label="Pay run sections"
            className="flex flex-wrap items-center gap-1"
          >
            {tabs.map((tab) => (
              <Link
                key={tab.href}
                href={tab.href}
                scroll={false}
                prefetch
                aria-current={tab.current ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-10 items-center rounded-md px-2.5 py-2 text-sm font-medium touch-manipulation xl:min-h-0 xl:py-1.5 xl:text-xs",
                  UI_MOTION.control,
                  tab.current ? UI_MOTION.tabActive : UI_MOTION.tabIdle,
                )}
              >
                {tab.label}
              </Link>
            ))}
          </nav>
        </div>

        <PayRunHeaderActionsSlotContext.Provider value={actionsSlotId}>
          {children}
        </PayRunHeaderActionsSlotContext.Provider>
      </PageShell>
    </BreadcrumbLabelOverridesProvider>
  );
}
