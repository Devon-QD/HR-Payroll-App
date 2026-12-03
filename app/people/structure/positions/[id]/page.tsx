import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  FileText,
  Plus,
  UserPlus,
  UsersRound,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { OverflowMenu } from "@/src/components/overflow-menu";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { PageShell } from "@/src/components/layout/page-shell";
import {
  HubEmptyState,
  HubMetricGrid,
  HubMetricTile,
  HubPanel,
} from "@/src/components/layout/hub-ui";
import {
  activeStateBadgeVariant,
  employmentStatusBadgeVariant,
} from "@/src/config/ui-colors";
import { PositionLeaveWorkflowPanel } from "@/src/modules/hr/components/position-leave-workflow-panel";
import { getPositionLeaveWorkflowAssignment } from "@/src/modules/hr/data/get-leave-workflow-profiles";
import { getPositionProfile } from "@/src/modules/hr/data/get-people-structure";
import { requirePeopleDirectoryAccess } from "@/src/modules/hr/data/require-people-access";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";

export const metadata: Metadata = {
  title: "Position",
};

export const dynamic = "force-dynamic";

export default async function PositionPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  const capabilities = await requirePeopleDirectoryAccess();
  const canManage = capabilities.can("people.manage");

  const { id } = await params;
  const [position, leaveWorkflowAssignment] = await Promise.all([
    getPositionProfile(id),
    getPositionLeaveWorkflowAssignment(id),
  ]);

  if (!position) {
    notFound();
  }

  const currentJobDescription = position.jobDescriptions.find(
    (jobDescription) => jobDescription.isCurrent,
  );

  return (
    <>
      <BreadcrumbRecordName href={`/people/structure/positions/${position.id}`} name={position.title} />
      <PageShell size="lg">
        <PeoplePageHeader
          code={position.code || position.department.code || undefined}
          title={position.title}
          section="Position"
          description={`${position.department.name}${position.description ? ` · ${position.description}` : ""}`}
          status={
            <Badge variant={activeStateBadgeVariant(position.isActive)}>
              {position.isActive ? "Active" : "Inactive"}
            </Badge>
          }
          actions={
            <>
              {canManage ? (
                <Button
                  nativeButton={false}
                  render={
                    <Link
                      href={`/people/structure/positions/${position.id}/job-descriptions/new`}
                    />
                  }
                >
                  <Plus />
                  New job description
                </Button>
              ) : null}
              <OverflowMenu
                label="Position actions"
                items={[
                  {
                    key: "job-descriptions",
                    label: "Job descriptions",
                    href: `/people/structure/positions/${position.id}/job-descriptions`,
                  },
                  ...(canManage
                    ? [
                        {
                          key: "reporting",
                          label: "Reporting and cover",
                          href: `/people/structure?tab=structure&position=${position.id}`,
                        },
                        {
                          key: "assign",
                          label: "Assign employee",
                          href: `/people/structure/positions/${position.id}/assignments/new`,
                        },
                        {
                          key: "edit",
                          label: "Edit position",
                          href: `/people/structure/positions/${position.id}/edit`,
                          separatorBefore: true,
                        },
                      ]
                    : []),
                ]}
              />
            </>
          }
        />

        <HubMetricGrid columns={4}>
          <HubMetricTile
            label="Employees assigned"
            value={position.employees.length}
            icon={UsersRound}
          />
          <HubMetricTile
            label="Job-description versions"
            value={position.jobDescriptions.length}
            icon={FileText}
          />
          <HubMetricTile
            label="Current version"
            value={
              currentJobDescription
                ? `v${currentJobDescription.versionNumber}`
                : "None"
            }
            icon={FileText}
          />
          <HubPanel>
            <p className="text-xs text-muted-foreground">Department</p>
            <Link
              href={`/people/structure/departments/${position.department.id}`}
              className="mt-2 block text-sm font-medium hover:underline"
            >
              {position.department.name}
            </Link>
          </HubPanel>
        </HubMetricGrid>

        {leaveWorkflowAssignment ? (
          <PositionLeaveWorkflowPanel
            assignment={leaveWorkflowAssignment}
            canManage={canManage}
          />
        ) : null}

        <section>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <UsersRound className="size-4 text-muted-foreground" />
              <h2 className="text-[0.9375rem] font-semibold text-heading">
                Assigned employees
              </h2>
            </div>

            {canManage ? (
              <Button
                nativeButton={false}
                size="sm"
                render={
                  <Link
                    href={`/people/structure/positions/${position.id}/assignments/new`}
                  />
                }
              >
                <UserPlus />
                Assign employee
              </Button>
            ) : null}
          </div>

          {position.employees.length === 0 ? (
            <HubEmptyState message="No employees are assigned to this position yet. Use Assign employee to place someone here." />
          ) : (
            <div className="divide-y divide-border/70">
              {position.employees.map((employee) => (
                <Link
                  key={employee.id}
                  href={`/people/employees/${employee.id}`}
                  className="flex items-center justify-between gap-4 py-4 hover:bg-muted/20"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {employee.firstName} {employee.lastName}
                    </p>
                    <p className="mt-1 font-mono text-xs text-muted-foreground">
                      {employee.employeeNumber}
                    </p>
                  </div>

                  <Badge
                    variant={employmentStatusBadgeVariant(
                      employee.employmentStatus,
                    )}
                  >
                    {employee.employmentStatus}
                  </Badge>
                </Link>
              ))}
            </div>
          )}
        </section>
      </PageShell>
    </>
  );
}
