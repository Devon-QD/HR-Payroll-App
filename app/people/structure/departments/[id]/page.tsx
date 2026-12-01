import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  BriefcaseBusiness,
  UsersRound,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PeoplePageHeader } from "@/src/modules/hr/components/people-page-header";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageShell } from "@/src/components/layout/page-shell";
import { activeStateBadgeVariant } from "@/src/config/ui-colors";
import { DepartmentDetailActions } from "@/src/modules/hr/components/department-detail-actions";
import { getDepartmentProfile } from "@/src/modules/hr/data/get-people-structure";
import { requirePeopleDirectoryAccess } from "@/src/modules/hr/data/require-people-access";
import { BreadcrumbRecordName } from "@/src/components/layout/breadcrumb-label-overrides";

export const metadata: Metadata = {
  title: "Department",
};

export const dynamic = "force-dynamic";

export default async function DepartmentPage({
  params,
}: {
  params: Promise<{
    id: string;
  }>;
}) {
  const capabilities = await requirePeopleDirectoryAccess();
  const canManage = capabilities.can("people.manage");

  const { id } = await params;
  const department = await getDepartmentProfile(id);

  if (!department) {
    notFound();
  }

  return (
    <>
      <BreadcrumbRecordName href={`/people/structure/departments/${department.id}`} name={department.name} />
      <PageShell size="lg">
        <PeoplePageHeader
          code={department.code || undefined}
          title={department.name}
          section="Department"
          description={department.description || "Department profile, positions and assigned employees."}
          status={
            <Badge variant={activeStateBadgeVariant(department.isActive)}>
              {department.isActive ? "Active" : "Inactive"}
            </Badge>
          }
          actions={
            canManage ? (
              <DepartmentDetailActions
                departmentId={department.id}
                departmentName={department.name}
                editHref={`/people/structure/departments/${department.id}/edit`}
              />
            ) : undefined
          }
        />

        <section>
          <div className="mb-4 flex items-center gap-2">
            <BriefcaseBusiness className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold tracking-wide uppercase">
              Positions
            </h2>
          </div>

          {department.positions.length === 0 ? (
            <HubEmptyState message="No positions are assigned to this department." />
          ) : (
            <div className="divide-y divide-border/70">
              {department.positions.map((position) => (
                <Link
                  key={position.id}
                  href={`/people/structure/positions/${position.id}`}
                  className="flex items-center justify-between gap-4 py-4 hover:bg-muted/20"
                >
                  <div>
                    <p className="text-sm font-medium">{position.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {position.description || "No description provided."}
                    </p>
                  </div>

                  <span className="text-xs text-muted-foreground">
                    {position.employeeCount} employee
                    {position.employeeCount === 1 ? "" : "s"}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section>
          <div className="mb-4 flex items-center gap-2">
            <UsersRound className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold tracking-wide uppercase">
              Assigned employees
            </h2>
          </div>

          {department.employees.length === 0 ? (
            <HubEmptyState message="No employees are assigned to this department." />
          ) : (
            <div className="divide-y divide-border/70">
              {department.employees.map((employee) => (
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

                  <span className="text-xs text-muted-foreground">
                    {employee.positionTitle || "Unassigned"}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </PageShell>
    </>
  );
}
