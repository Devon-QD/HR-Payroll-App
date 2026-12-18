import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { MePaySwitch } from "@/src/modules/hr/components/me-pay-switch";
import { SelfServicePayslipHistory } from "@/src/modules/payroll/components/self-service-payslip-history";
import { getEmployeePostedPayslipHistory } from "@/src/modules/payroll/data/get-pay-runs";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = {
  title: "Payslips",
};

export const dynamic = "force-dynamic";

export default async function MyPayslipHistoryPage() {
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("people.profile.view_own")) {
    redirect("/");
  }

  if (!capabilities.employeeId) {
    redirect("/me");
  }

  const [me, history] = await Promise.all([
    prisma.employee.findUnique({ where: { id: capabilities.employeeId }, select: { workforceCategory: true } }),
    getEmployeePostedPayslipHistory(capabilities.employeeId, { all: true }),
  ]);
  const isBoard = me?.workforceCategory === "BOARD";

  return (
    <div className="space-y-4">
      <MePaySwitch current="payslips" showExpenses={!isBoard} />
      <SelfServicePayslipHistory
        items={history.items}
        emptyMessage="No posted payslips yet. Official history appears here after payroll posts a run."
        heading="Payslips"
      />
    </div>
  );
}
