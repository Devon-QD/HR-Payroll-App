import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { todayIsoDate } from "@/src/lib/today";
import { requireSessionOrganizationId } from "@/src/modules/auth/lib/organization-scope";
import { getGovernanceViewer } from "@/src/modules/governance/data/access";
import { loadWorkspace } from "@/src/modules/governance/data/workspace";
import { forOrganisationPage } from "@/src/modules/governance/lib/organisation-page";
import { isGovernanceLive } from "@/src/modules/governance/services/upkeep";
import { PeopleOrganizationWorkspace } from "@/src/modules/hr/components/people-organization-workspace";
import { getLeaveRoutingPreviewForPosition } from "@/src/modules/hr/data/get-leave-routing-preview";
import { getOrganizationChart } from "@/src/modules/hr/data/get-organization-chart";
import { getOrganizationCover } from "@/src/modules/hr/data/get-organization-cover";
import { getPeopleStructure } from "@/src/modules/hr/data/get-people-structure";
import { getCurrentJobDescriptionFiles } from "@/src/modules/hr/data/get-position-job-description-files";
import { requirePeopleDirectoryAccess } from "@/src/modules/hr/data/require-people-access";
import { EMPTY_COVER_DIRECTORY, parseOrganizationTab } from "@/src/modules/hr/lib/organization-cover";
import { buildOrganizationHierarchyHealth } from "@/src/modules/hr/lib/organization-hierarchy-health";

export const metadata: Metadata = { title: "Organisation" };
export const dynamic = "force-dynamic";

type Params = { department?: string; position?: string; tab?: string; view?: string; focus?: string; asOf?: string };

const one = (value: unknown) => (typeof value === "string" && value ? value : null);

export default async function PeopleStructurePage({ searchParams }: { searchParams: Promise<Params> }) {
  const viewer = await getGovernanceViewer();
  // Someone who looks after governance may open this without the staff directory.
  if (!viewer.canView) await requirePeopleDirectoryAccess();
  const [params, organizationId] = await Promise.all([searchParams, requireSessionOrganizationId()]);

  const asked = one(params.asOf);
  const past = viewer.canView && asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked < todayIsoDate() && !Number.isNaN(Date.parse(asked)) ? asked : null;
  const position = one(params.position);
  const [workspace, governed, departments, chartData, coverDirectory] = await Promise.all([
    loadWorkspace(organizationId, past ? new Date(`${past}T00:00:00.000Z`) : undefined),
    isGovernanceLive(organizationId),
    getPeopleStructure(),
    getOrganizationChart(),
    getOrganizationCover(),
  ]);
  if (!chartData) notFound();
  const [leaveRoutingPreview, jobDescriptions] = await Promise.all([
    position && !governed ? getLeaveRoutingPreviewForPosition(position) : null,
    getCurrentJobDescriptionFiles(departments.flatMap((d) => d.positions.map((p) => p.id))),
  ]);

  return (
    <PeopleOrganizationWorkspace
      workspace={forOrganisationPage(workspace, viewer.canView)}
      departments={departments}
      chartData={chartData}
      canManage={viewer.canManagePeople}
      seesGovernance={viewer.canView}
      canEditRelationships={viewer.canManage}
      governed={governed}
      historical={past != null}
      initial={{ tab: parseOrganizationTab(one(params.tab) ?? undefined), view: one(params.view) ?? "people", focus: one(params.focus), position, department: one(params.department) }}
      hierarchyHealth={buildOrganizationHierarchyHealth(chartData)}
      coverDirectory={coverDirectory ?? EMPTY_COVER_DIRECTORY}
      leaveRoutingPreview={leaveRoutingPreview}
      jobDescriptions={Object.fromEntries(jobDescriptions)}
    />
  );
}
