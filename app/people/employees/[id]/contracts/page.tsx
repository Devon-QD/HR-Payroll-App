import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageActionsEnd } from "@/src/components/layout/page-actions";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { ConcurrentAppointmentsPanel } from "@/src/modules/employment-config/components/concurrent-appointments-panel";
import { listConcurrentAppointments } from "@/src/modules/employment-config/data/get-concurrent-appointments";
import { EmployeeContractHistoryPanel } from "@/src/modules/hr/components/employee-contract-history-panel";
import { EmployeeSectionChrome } from "@/src/modules/hr/components/employee-section-chrome";
import { MePageHeader } from "@/src/modules/hr/components/me-page-header";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeContractHistory } from "@/src/modules/hr/data/get-employment-contracts";
import { getProbationWarningDays } from "@/src/modules/hr/data/probation-warning";
import { getSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { resolveEmployeeContractAccess } from "@/src/modules/hr/data/require-people-access";
import { redirectBoardMemberRecord } from "@/src/modules/hr/data/redirect-board-member-record";
import { viewerAccessFor } from "@/src/modules/employment-config/data/load-employment-config";

export const metadata: Metadata = {
  title: "Employment contracts",
};

export const dynamic = "force-dynamic";

export default async function EmployeeContractsPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  const { id } = await params;
  await redirectBoardMemberRecord(id);
  const access = await resolveEmployeeContractAccess(id);
  const [history, chrome, appointments] = await Promise.all([
    getEmployeeContractHistory(id),
    access.isSelfService ? Promise.resolve(null) : getEmployeeEntityChrome(id),
    listConcurrentAppointments(id),
  ]);

  if (!history) {
    notFound();
  }

  // Pay is removed from the data, not just hidden, when the viewer may not see it.
  const showPay = viewerAccessFor(access.capabilities, id).remuneration;
  const displayName = `${history.employee.firstName} ${history.employee.lastName}`;
  const headerActions = access.canManage ? (
    <PageActionsEnd>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          nativeButton={false}
          render={
            <Link
              href={`/people/employees/${history.employee.id}/contracts/new`}
            />
          }
        >
          <Plus />
          New contract
        </Button>
        <OverflowMenu
          label="Contract list actions"
          items={[
            {
              key: "acting",
              label: "New acting appointment",
              href: `/people/employees/${history.employee.id}/contracts/appointments/new`,
            },
          ]}
        />
      </div>
    </PageActionsEnd>
  ) : undefined;

  const panel = (
    <>
      <EmployeeContractHistoryPanel
        employeeId={history.employee.id}
        contracts={
          showPay
            ? history.contracts
            : history.contracts.map((contract) => ({ ...contract, baseSalary: "", allowanceItems: [] }))
        }
        showPay={showPay}
        probationWarningDays={await getProbationWarningDays(await getSessionOrganizationId())}
      />
      <ConcurrentAppointmentsPanel
        employeeId={history.employee.id}
        appointments={appointments}
      />
    </>
  );

  if (access.showPeopleNav && chrome) {
    return (
      <EmployeeSectionChrome
        chrome={chrome}
        current="contracts"
        actions={headerActions}
      >
        {panel}
      </EmployeeSectionChrome>
    );
  }

  return (
    <PageShell size="lg">
      {access.isSelfService ? (
        <MePageHeader
          code={history.employee.employeeNumber}
          title={displayName}
          section="Contracts"
          actions={headerActions}
        />
      ) : (
        <PageHeader
          code={history.employee.employeeNumber}
          title={displayName}
          section="Contracts"
          description={
            chrome?.workforceCategory === "BOARD"
              ? "Board member"
              : chrome?.positionTitle ?? undefined
          }
          actions={headerActions}
        />
      )}
      {panel}
    </PageShell>
  );
}
