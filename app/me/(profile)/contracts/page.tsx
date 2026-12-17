import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmploymentContractLifecyclePanel } from "@/src/modules/hr/components/employment-contract-lifecycle-panel";
import { EmployeeContractHistoryPanel } from "@/src/modules/hr/components/employee-contract-history-panel";
import { prisma } from "@/lib/prisma";
import { formatDisplayDate, formatMoney } from "@/src/lib/format";
import { getEmployeeContractHistory } from "@/src/modules/hr/data/get-employment-contracts";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";
import { contractStatusLabel } from "@/src/modules/hr/lib/contract-lifecycle";
import { expectedSignature } from "@/src/modules/signoff/lib/sign-off";

export const metadata: Metadata = {
  title: "My Contracts",
};

export const dynamic = "force-dynamic";

export default async function MyContractsPage() {
  const capabilities = await requireAuthenticatedCapabilities();

  if (!capabilities.can("people.profile.view_own")) {
    redirect("/");
  }

  if (!capabilities.employeeId) {
    redirect("/me");
  }

  const employeeId = capabilities.employeeId;
  const me = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: { firstName: true, lastName: true, preferredName: true },
  });
  const myName = me ? expectedSignature(me) : "";

  const [history, awaitingAcceptance] = await Promise.all([
    getEmployeeContractHistory(employeeId),
    prisma.employmentContract.findMany({
      where: {
        employeeId,
        status: { in: ["APPROVED", "AWAITING_SIGNATURE"] },
        employeeSignedAt: null,
      },
      orderBy: [{ startDate: "desc" }],
      select: {
        id: true,
        contractNumber: true,
        status: true,
        startDate: true,
        endDate: true,
        jobTitle: true,
        baseSalary: true,
        currency: true,
        employeeSignedAt: true,
        orgSignedAt: true,
        documentFileName: true,
      },
    }),
  ]);

  return (
    <>
      {awaitingAcceptance.length > 0 ? (
        <section className="space-y-4 rounded-xl border border-warning/30 bg-warning-bg px-5 py-5">
          <h2 className="text-[0.9375rem] font-semibold text-heading">
            Awaiting your acceptance ({awaitingAcceptance.length})
          </h2>
          <ul className="space-y-6">
            {awaitingAcceptance.map((contract) => (
              <li key={contract.id} className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{contract.jobTitle}</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {contract.contractNumber ?? "No contract number"} ·{" "}
                      {formatDisplayDate(contract.startDate)} –{" "}
                      {formatDisplayDate(contract.endDate, {
                        fallback: "Open",
                      })}
                    </p>
                    <p className="mt-1 text-sm">
                      {contract.baseSalary == null ? "Salary to be confirmed" : formatMoney(contract.baseSalary.toString(), {
                        currency: contract.currency,
                      })}
                    </p>
                  </div>
                  <Badge variant="outline">
                    {contractStatusLabel(contract.status)}
                  </Badge>
                </div>
                <EmploymentContractLifecyclePanel
                  contractId={contract.id}
                  employeeId={employeeId}
                  status={contract.status}
                  employeeSignedAt={
                    contract.employeeSignedAt?.toISOString() ?? null
                  }
                  orgSignedAt={contract.orgSignedAt?.toISOString() ?? null}
                  documentFileName={contract.documentFileName}
                  canManage={false}
                  isEmployeeSelf
                  employeeName={myName}
                />
                <Button
                  nativeButton={false}
                  variant="outline"
                  size="sm"
                  render={
                    <Link
                      href={`/people/employees/${employeeId}/contracts/${contract.id}`}
                    />
                  }
                >
                  Open full contract
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <EmployeeContractHistoryPanel
        employeeId={employeeId}
        contracts={history?.contracts ?? []}
        emptyMessage="No employment contracts are on your file yet."
        probationWarningDays={await getProbationWarningDays(await getSessionOrganizationId())}
      />
    </>
  );
}
