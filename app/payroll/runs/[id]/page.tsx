import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { countApprovedExpensesForPayRun } from "@/src/modules/expenses/data/get-expenses";
import { PayRunDetailView } from "@/src/modules/payroll/components/pay-run-detail";
import { getPayRunPaymentStatusSummary } from "@/src/modules/payroll/data/get-payroll-payments";
import { getPayRunDetail } from "@/src/modules/payroll/data/get-pay-runs";
import { isPeriodRemittanceLedgerComplete } from "@/src/modules/payroll/data/get-statutory-remittance-ledger";
import { canApprovePayroll } from "@/src/modules/auth/lib/capability-check";
import { requirePayrollViewAccess } from "@/src/modules/payroll/data/require-payroll-access";

export const metadata: Metadata = {
  title: "Pay run",
};

export const dynamic = "force-dynamic";

type PayRunPageProps = {
  params: Promise<{ id: string }>;
};

export default async function PayRunPage({ params }: PayRunPageProps) {
  const [{ id }, capabilities] = await Promise.all([
    params,
    requirePayrollViewAccess(),
  ]);
  const [run, paymentSummary, pendingExpenseCount] = await Promise.all([
    getPayRunDetail(id, { actorUserId: capabilities.userId }),
    getPayRunPaymentStatusSummary(id),
    countApprovedExpensesForPayRun(id),
  ]);

  if (!run) {
    notFound();
  }

  const remittanceComplete = await isPeriodRemittanceLedgerComplete({
    periodId: run.period.id,
    periodKey: run.period.periodKey,
    actorUserId: capabilities.userId,
  });

  return (
    <PayRunDetailView
      run={run}
      canManage={capabilities.can("payroll.manage")}
      canApproveRun={canApprovePayroll(
        capabilities.permissions,
        "payroll.pay_runs.approve",
      )}
      paymentSummary={paymentSummary}
      remittanceComplete={remittanceComplete}
      pendingExpenseCount={pendingExpenseCount}
    />
  );
}
