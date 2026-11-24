import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/src/components/layout/page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import { cn } from "@/lib/utils";
import { EmployeeContractHistoryPanel } from "@/src/modules/hr/components/employee-contract-history-panel";
import { EmployeeEntityNav } from "@/src/modules/hr/components/employee-entity-nav";
import { MePageHeader } from "@/src/modules/hr/components/me-page-header";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { getEmployeeEntityChrome } from "@/src/modules/hr/data/get-employee-entity-chrome";
import { getEmployeeContractHistory } from "@/src/modules/hr/data/get-employment-contracts";
import { resolveEmployeeContractAccess } from "@/src/modules/hr/data/require-people-access";
import {
  employeeLeadershipAccentClass,
  employeeLeadershipBadgeClass,
  employeeHeaderBadgeLabel,
} from "@/src/modules/hr/lib/employee-leadership-role";

export const metadata: Metadata = {
  title: "Employment Contracts",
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
  const access = await resolveEmployeeContractAccess(id);
  const [history, chrome] = await Promise.all([
    getEmployeeContractHistory(id),
    access.isSelfService ? Promise.resolve(null) : getEmployeeEntityChrome(id),
  ]);

  if (!history) {
    notFound();
  }

  const profileHref = access.isSelfService
    ? "/me"
    : `/people/employees/${history.employee.id}`;

  const headerTitle = access.isSelfService
    ? "My Contracts"
    : "Employment Contracts";
  const headerDescription = access.isSelfService
    ? `Your employment contracts · ${history.employee.employeeNumber}`
    : `${history.employee.firstName} ${history.employee.lastName} · ${history.employee.employeeNumber}`;
  const headerActions = access.canManage ? (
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
  ) : undefined;

  const leadershipBadge =
    chrome != null ? (
      <Badge
        variant="outline"
        className={cn(employeeLeadershipBadgeClass(chrome.leadershipRole))}
      >
        {employeeHeaderBadgeLabel(
          chrome.leadershipRole,
          chrome.positionTitle,
        )}
      </Badge>
    ) : null;

  return (
    <PageShell size="lg">
      {access.showPeopleNav ? (
        <PeoplePageHeader
          title={headerTitle}
          description={headerDescription}
          backHref={profileHref}
          backLabel={access.isSelfService ? "My profile" : "Employee"}
          actions={headerActions}
          badge={access.isSelfService ? undefined : leadershipBadge}
          titleAccentClassName={
            chrome
              ? employeeLeadershipAccentClass(chrome.leadershipRole)
              : undefined
          }
        />
      ) : access.isSelfService ? (
        <MePageHeader
          title={headerTitle}
          description={headerDescription}
          backHref={profileHref}
          backLabel="My profile"
          actions={headerActions}
        />
      ) : (
        <PageHeader
          title={headerTitle}
          description={headerDescription}
          backHref={profileHref}
          backLabel="Employee"
          actions={headerActions}
        />
      )}

      {!access.isSelfService && chrome ? (
        <EmployeeEntityNav
          employeeId={chrome.id}
          current="contracts"
          workforceCategory={chrome.workforceCategory}
          isFullEmployee={chrome.isFullEmployee}
        />
      ) : null}

      <EmployeeContractHistoryPanel
        employeeId={history.employee.id}
        contracts={history.contracts}
      />
    </PageShell>
  );
}
