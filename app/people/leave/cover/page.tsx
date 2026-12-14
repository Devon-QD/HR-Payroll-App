import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { HubEmptyState } from "@/src/components/layout/hub-ui";
import { PageSection } from "@/src/components/layout/page-section";
import { SettingsSectionChrome } from "@/src/components/settings/settings-section-chrome";
import { SectionHeading } from "@/src/components/ui/section-heading";
import { LEAVE_COVER_VIEW } from "@/src/config/settings-nav.config";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getGovernancePolicy } from "@/src/modules/governance/services/policy";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";
import { DepartmentMinimumsForm, LeaveAwayLimitForm } from "@/src/modules/hr/components/leave-cover-forms";
import { requireAuthenticatedCapabilities } from "@/src/modules/hr/data/require-people-access";

export const metadata: Metadata = { title: "Leave cover limits" };
export const dynamic = "force-dynamic";

/** Settings → Leave → Leave cover limits: both limits on who can be away, on one page. */
export default async function LeaveCoverPage() {
  const capabilities = await requireAuthenticatedCapabilities();
  if (!capabilities.canAny(...LEAVE_COVER_VIEW)) notFound();
  const organizationId = await requireSessionOrganizationId();
  const [policy, live, departments, staff] = await Promise.all([
    getGovernancePolicy(organizationId),
    isGovernanceLive(organizationId),
    prisma.department.findMany({
      where: { organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, minimumOnDuty: true },
    }),
    // Counted the way the approval check counts them: staff at work or on leave, no Board members.
    prisma.employee.groupBy({
      by: ["departmentId"],
      where: {
        organizationId,
        deletedAt: null,
        isArchived: false,
        employmentStatus: { in: ["ACTIVE", "ON_LEAVE"] },
        workforceCategory: { not: "BOARD" },
      },
      _count: { _all: true },
    }),
  ]);
  const headcount = new Map(staff.map((row) => [row.departmentId, row._count._all]));

  return (
    <SettingsSectionChrome
      title="Leave cover limits"
      description="How many people must stay at work, and how many can be away at once."
    >
      <PageSection aria-labelledby="minimum-heading" className="space-y-3">
        <SectionHeading id="minimum-heading">People needed at work</SectionHeading>
        <p className="text-sm text-muted-foreground">
          Who&apos;s Out shows a department as short when fewer people than this are at work. Blank means no minimum.
        </p>
        {departments.length ? (
          <DepartmentMinimumsForm
            departments={departments.map((d) => ({ id: d.id, name: d.name, minimum: d.minimumOnDuty, headcount: headcount.get(d.id) ?? 0 }))}
            canEdit={capabilities.can("people.manage")}
          />
        ) : (
          <HubEmptyState message="No departments yet. Add them in Departments & positions." />
        )}
      </PageSection>

      <PageSection aria-labelledby="away-heading" className="space-y-3">
        <SectionHeading id="away-heading">People away at once</SectionHeading>
        {live ? null : (
          <p className="rounded-xl border border-info/40 bg-info-bg p-3 text-sm">
            These two are checked when leave is approved through Workflow Studio. Leave still uses the earlier approval routes, so nothing here
            stops or warns about a request yet.
          </p>
        )}
        <LeaveAwayLimitForm maxAway={policy.maxSimultaneousAbsences} enforce={policy.enforceStaffing} canEdit={capabilities.can("governance.manage")} />
      </PageSection>
    </SettingsSectionChrome>
  );
}
