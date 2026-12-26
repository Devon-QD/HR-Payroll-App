import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { HandCoins } from "lucide-react";

import { Button } from "@/components/ui/button";
import Link from "@/src/components/app/link";
import { CalmCard } from "@/src/components/record/detail";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getFinalPayStatement } from "@/src/modules/payroll/data/get-final-pay";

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

  const [me, history, finalPay] = await Promise.all([
    prisma.employee.findUnique({ where: { id: capabilities.employeeId }, select: { workforceCategory: true } }),
    getEmployeePostedPayslipHistory(capabilities.employeeId, { all: true }),
    getSessionOrganizationId().then((id) => (id ? getFinalPayStatement(id, { employeeId: capabilities.employeeId! }) : null)),
  ]);
  const isBoard = me?.workforceCategory === "BOARD";

  return (
    <div className="space-y-4">
      <MePaySwitch current="payslips" showExpenses={!isBoard} />
      {finalPay?.released ? (
        <CalmCard icon={HandCoins} title="Final pay statement" meta={<Button nativeButton={false} size="sm" variant="outline" render={<Link href="/me/final-pay/print" />}>Open statement</Button>}>
          <p className="text-sm text-muted-foreground">What your last pay was made of, and what comes next.</p>
        </CalmCard>
      ) : null}
      <SelfServicePayslipHistory
        items={history.items}
        emptyMessage="No posted payslips yet. Official history appears here after payroll posts a run."
        heading="Payslips"
      />
    </div>
  );
}
