import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PeopleOrganizationWorkspace } from "@/src/modules/hr/components/people-organization-workspace";
import { getOrganizationCover } from "@/src/modules/hr/data/get-organization-cover";
import { getLeaveRoutingPreviewForPosition } from "@/src/modules/hr/data/get-leave-routing-preview";
import { getOrganizationChart } from "@/src/modules/hr/data/get-organization-chart";
import { getCurrentJobDescriptionFiles } from "@/src/modules/hr/data/get-position-job-description-files";
import { getPeopleStructure } from "@/src/modules/hr/data/get-people-structure";
import { requirePeopleDirectoryAccess } from "@/src/modules/hr/data/require-people-access";
import { buildOrganizationHierarchyHealth } from "@/src/modules/hr/lib/organization-hierarchy-health";
import type { OrganizationSelection } from "@/src/modules/hr/lib/organization-chart-view";
import { EMPTY_COVER_DIRECTORY, parseOrganizationTab } from "@/src/modules/hr/lib/organization-cover";

export const metadata: Metadata = {
  title: "Organization",
};

export const dynamic = "force-dynamic";

type SearchParams = Promise<{
  department?: string;
  position?: string;
  tab?: string;
}>;

function parseSearchSelection(params: {
  department?: string;
  position?: string;
}): OrganizationSelection | undefined {
  if (params.position) {
    return {
      type: "position",
      positionId: params.position,
    };
  }

  if (params.department) {
    return {
      type: "department",
      departmentId: params.department,
    };
  }

  return undefined;
}

export default async function PeopleStructurePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const capabilities = await requirePeopleDirectoryAccess();

  const [departments, chartData, coverDirectory] = await Promise.all([
    getPeopleStructure(),
    getOrganizationChart(),
    getOrganizationCover(),
  ]);

  if (!chartData) {
    notFound();
  }

  const params = await searchParams;
  const initialSelection = parseSearchSelection(params);
  const hierarchyHealth = buildOrganizationHierarchyHealth(chartData);
  const leaveRoutingPreview =
    initialSelection?.type === "position"
      ? await getLeaveRoutingPreviewForPosition(initialSelection.positionId)
      : null;
  const canManage = capabilities.can("people.manage");
  const jobDescriptions = Object.fromEntries(
    await getCurrentJobDescriptionFiles(departments.flatMap((department) => department.positions.map((position) => position.id))),
  );

  return (
    <PeopleOrganizationWorkspace
      departments={departments}
      chartData={chartData}
      canManage={canManage}
      initialSelection={initialSelection}
      initialTab={parseOrganizationTab(params.tab)}
      hierarchyHealth={hierarchyHealth}
      coverDirectory={coverDirectory ?? EMPTY_COVER_DIRECTORY}
      leaveRoutingPreview={leaveRoutingPreview}
      jobDescriptions={jobDescriptions}
    />
  );
}
