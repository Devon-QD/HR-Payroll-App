"use client";

import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";

import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { Term } from "@/src/components/ui/term";
import { PayrollNav } from "@/src/modules/payroll/components/payroll-nav";
import {
  PAYROLL_HEADER_ACTIONS_SLOT_CLASS,
  PAYROLL_HUB_PATHS,
  PAYROLL_SHELL_SIZE,
} from "@/src/modules/payroll/lib/payroll-shell";
import { RecordBodyTransition } from "@/src/components/layout/page-transition";

export {
  PAYROLL_HEADER_ACTIONS_SLOT_CLASS,
  PAYROLL_SHELL_SIZE,
} from "@/src/modules/payroll/lib/payroll-shell";

const HUB_META: Record<string, { section: string; description: ReactNode }> = {
  "/payroll": {
    section: "Readiness",
    description: (
      <>
        Payroll readiness for active payees before the next <Term code="PAY_RUN">pay run</Term>. Fix blocking
        issues before inclusion; warnings do not block payment.
      </>
    ),
  },
  "/payroll/runs": {
    section: "Runs",
    description: (
      <>
        Monthly <Term code="PAY_PERIOD">payroll periods</Term> and <Term code="PAY_RUN">pay runs</Term>. Draft
        runs snapshot current calc; <Term code="POSTED">posting</Term> freezes amounts.
      </>
    ),
  },
  "/payroll/expenses": {
    section: "Expenses",
    description:
      "Expense claims to approve and to pay. Add approved claims to a draft pay run; they are paid tax-free with salary. Staff claim from My Profile.",
  },
  "/payroll/salaries": {
    section: "Salaries",
    description:
      "Current contract pay for active employees, board members, and other payees. Filter by payee group to match how pay runs are split. Master pay data — not posted payroll history.",
  },
  "/payroll/board": {
    section: "Board members",
    description: (
      <>
        Board members are paid through payroll only (<Term code="PAYE">PAYE</Term>). Fees, PAYE status and
        payslips; pay runs include them as before.
      </>
    ),
  },
  "/payroll/bank-changes": {
    section: "Bank changes",
    description:
      "Employees asking to be paid to a new account. Each can be approved 3 working days after it was asked for, with your authenticator code.",
  },
  "/payroll/calculator": {
    section: "Calculator",
    description:
      "Work out take-home pay, the salary needed for a take-home amount, what a person costs to employ, or tax for a full year. Uses the same calculation as payslips; nothing is saved.",
  },
  "/payroll/gratuity": {
    section: "Gratuity",
    description: (
      <>
        Estimate, approve, schedule, and remit tax for contract-end <Term code="GRATUITY">gratuity</Term>. The
        year filter uses each contract period’s end date.
      </>
    ),
  },
};

/**
 * PayrollNav list hubs — persistent section chrome (Payroll / {child} + nav).
 * Deep routes (pay-run workspace, settings, employee setup, creates) own
 * their headers; AppHeader crumbs root under Payroll.
 */
export function isPayrollHubPath(pathname: string): boolean {
  return (PAYROLL_HUB_PATHS as readonly string[]).includes(pathname);
}

const PayrollHubActionsSlotContext = createContext<string | null>(null);

/**
 * Portals hub-primary actions onto the shared Payroll identity row
 * (e.g. New period, readiness print ⋮).
 */
export function PayrollHubHeaderActions({
  children,
}: {
  children: ReactNode;
}) {
  const slotId = useContext(PayrollHubActionsSlotContext);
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

type PayrollSectionChromeProps = {
  children: ReactNode;
};

/**
 * Persistent Payroll section shell for the four hubs. Layout keeps this
 * mounted while Readiness / Runs / Salaries / Gratuity swap body only.
 * Settings, pay-run detail, and other deep routes skip chrome.
 */
export function PayrollSectionChrome({ children }: PayrollSectionChromeProps) {
  const pathname = usePathname();
  const rawSlotId = useId();
  const actionsSlotId = `payroll-hub-actions-${rawSlotId.replace(/:/g, "")}`;
  const hub = HUB_META[pathname];

  if (!hub) {
    return <>{children}</>;
  }

  return (
    <PayrollHubActionsSlotContext.Provider value={actionsSlotId}>
      <PageShell size={PAYROLL_SHELL_SIZE}>
        <PageHeader
          title="Payroll"
          section={hub.section}
          description={hub.description}
          actions={
            <div id={actionsSlotId} className={PAYROLL_HEADER_ACTIONS_SLOT_CLASS} />
          }
        />
        <PayrollNav />
        {/* Only the body animates between hub pages; the header stays. */}
        <RecordBodyTransition className="flex min-w-0 flex-col gap-[inherit]">{children}</RecordBodyTransition>
      </PageShell>
    </PayrollHubActionsSlotContext.Provider>
  );
}
